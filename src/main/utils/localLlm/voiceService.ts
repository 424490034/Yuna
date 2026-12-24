/**
 * 语音输入 / 朗读服务：whisper-server 转写（空闲 10 分钟自动停止），llama-tts 分段朗读，资源下载到数据目录。
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, promises as fs } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import {
  cleanTranscript,
  isWav,
  speakableText,
  speechParts,
  TTS_FILES,
  WHISPER_MODELS,
  WHISPER_REPO,
  type VoiceDownload,
  type VoiceGet,
  type VoiceSettings,
  type VoiceStatus,
} from '../../../shared/localLlm/voice';
import { terminateLocalLlmProcessTree } from './LocalLlmProcessTree';
import { downloadFile, hfFileInfo, parseWhisperExpandedAssets, pickWhisperAsset } from './voiceDownload';

const EXE = process.platform === 'win32' ? '.exe' : '';
const IDLE_MS = 10 * 60_000;
const MAX_WAV_BYTES = 50 * 1024 * 1024;
const MAX_SPEAK_CHARS = 20_000;

// 语音服务依赖
export interface VoiceDeps {
  dataDir: string;
  settings: () => VoiceSettings;
  // llama-server 的路径（llama-tts 与它同目录）；没有引擎时抛出
  resolveEngineExe: () => Promise<string>;
  onAudio: (e: { id: string; part: number; wav: Uint8Array; last: boolean }) => void;
  onDownload: (d: VoiceDownload | null) => void;
  fetch?: typeof fetch;
  spawnProcess?: (cmd: string, args: string[], opts: { cwd?: string; env: NodeJS.ProcessEnv }) => ChildProcess;
  unzip?: (zip: string, dir: string) => Promise<void>;
}

// 取一个空闲端口
function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = address && typeof address === 'object' ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

// 终止进程树
function killTree(pid: number | undefined): void {
  if (!pid) return;
  void terminateLocalLlmProcessTree({ pid }).catch(() => undefined);
}

// whisper-server 参数
export function whisperArgs(model: string, port: number, language: string, gpu: boolean): string[] {
  const a = ['-m', model, '--host', '127.0.0.1', '--port', String(port), '-l', language || 'auto'];
  if (!gpu) a.push('-ng');
  return a;
}

// llama-tts 参数（新版 llama.cpp 多模态接口：主模型 -m + 声学投影 -mm）
export function ttsArgs(
  model: string,
  vocoder: string,
  text: string,
  out: string,
  gpuLayers: number,
): string[] {
  return ['-m', model, '-mm', vocoder, '-p', text, '-o', out, '--n-gpu-layers', String(gpuLayers), '--temp', '0'];
}

// 在目录下按文件名找文件（最多几层）
export async function findFile(root: string, name: string, depth = 4): Promise<string | null> {
  let entries: import('node:fs').Dirent[];
  try {
    entries = await fs.readdir(root, { withFileTypes: true });
  } catch {
    return null;
  }
  const hit = entries.find((e) => e.isFile() && e.name.toLowerCase() === name.toLowerCase());
  if (hit) return join(root, hit.name);
  if (depth <= 0) return null;
  for (const e of entries.filter((x) => x.isDirectory()).sort((a, b) => b.name.localeCompare(a.name))) {
    const f = await findFile(join(root, e.name), name, depth - 1);
    if (f) return f;
  }
  return null;
}

// 等待子进程结束并保留最后几行输出
function run(proc: ChildProcess): Promise<{ code: number | null; tail: string }> {
  return new Promise((resolve) => {
    const lines: string[] = [];
    const keep = (d: Buffer | string): void => {
      for (const l of String(d).split(/\r?\n/)) if (l.trim()) lines.push(l);
      if (lines.length > 12) lines.splice(0, lines.length - 12);
    };
    proc.stdout?.on('data', keep);
    proc.stderr?.on('data', keep);
    proc.once('error', (e) => resolve({ code: null, tail: e.message }));
    proc.once('close', (code) => resolve({ code, tail: lines.slice(-3).join(' ') }));
  });
}

// 语音服务
export class VoiceService {
  private whisper: { key: string; ready: Promise<string>; proc: ChildProcess | null } | null = null;
  private idle: NodeJS.Timeout | null = null;
  private speaking: { id: string; proc: ChildProcess | null; stopped: boolean } | null = null;
  private download: { status: VoiceDownload; ctrl: AbortController } | null = null;

  constructor(private readonly deps: VoiceDeps) {}

  // 模型目录
  private get modelsDir(): string {
    return join(this.deps.dataDir, 'models');
  }

  // whisper-server 路径
  private async whisperServerPath(): Promise<string | null> {
    const s = this.deps.settings().whisperServer.trim();
    if (s) return existsSync(s) ? s : null;
    return findFile(join(this.deps.dataDir, 'whisper'), `whisper-server${EXE}`);
  }

  // whisper 模型路径
  private whisperModelPath(): string | null {
    const s = this.deps.settings().whisperModel.trim();
    if (s) return existsSync(s) ? s : null;
    for (const m of WHISPER_MODELS) {
      const p = join(this.modelsDir, m.file);
      if (existsSync(p)) return p;
    }
    return null;
  }

  // TTS 模型与 vocoder 路径
  private ttsPaths(): { model: string | null; vocoder: string | null } {
    const s = this.deps.settings();
    const pick = (set: string, file: string): string | null => {
      if (set.trim()) return existsSync(set.trim()) ? set.trim() : null;
      const p = join(this.modelsDir, file);
      return existsSync(p) ? p : null;
    };
    return {
      model: pick(s.ttsModel, TTS_FILES.model.file),
      vocoder: pick(s.ttsVocoder, TTS_FILES.vocoder.file),
    };
  }

  // llama-tts 路径（引擎目录里）
  private async ttsTool(): Promise<string | null> {
    try {
      const p = join(dirname(await this.deps.resolveEngineExe()), `llama-tts${EXE}`);
      return existsSync(p) ? p : null;
    } catch {
      return null;
    }
  }

  // 当前状态
  async status(): Promise<VoiceStatus> {
    const tts = this.ttsPaths();
    return {
      whisperServer: await this.whisperServerPath(),
      whisperModel: this.whisperModelPath(),
      ttsTool: await this.ttsTool(),
      ttsModel: tts.model,
      ttsVocoder: tts.vocoder,
      download: this.download ? { ...this.download.status } : null,
    };
  }

  // 启动子进程
  private spawn(
    cmd: string,
    args: string[],
    opts: { cwd?: string; env: NodeJS.ProcessEnv },
  ): ChildProcess {
    return this.deps.spawnProcess
      ? this.deps.spawnProcess(cmd, args, opts)
      : spawn(cmd, args, { ...opts, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  }

  // 启动 whisper-server（同配置复用）
  private startWhisper(server: string, model: string): Promise<string> {
    const s = this.deps.settings();
    const key = `${server}|${model}|${s.language}|${s.whisperGpu}`;
    if (this.whisper?.key === key) return this.whisper.ready;
    this.stopWhisper();
    const entry: { key: string; ready: Promise<string>; proc: ChildProcess | null } = {
      key,
      ready: Promise.resolve(''),
      proc: null,
    };
    entry.ready = (async () => {
      const port = await freePort();
      const env: NodeJS.ProcessEnv = { ...process.env };
      if (!s.whisperGpu) env.CUDA_VISIBLE_DEVICES = '';
      const proc = this.spawn(server, whisperArgs(model, port, s.language, s.whisperGpu), {
        cwd: dirname(server),
        env,
      });
      entry.proc = proc;
      let ended: string | null = null;
      void run(proc).then((r) => {
        ended = `whisper-server ended (exit code ${r.code}). ${r.tail}`.trim();
        if (this.whisper === entry) this.whisper = null;
      });
      const base = `http://127.0.0.1:${port}`;
      const f = this.deps.fetch ?? fetch;
      const until = Date.now() + 120_000;
      while (Date.now() < until) {
        if (ended) throw new Error(ended);
        try {
          await f(`${base}/`, { signal: AbortSignal.timeout(2000) });
          return base;
        } catch {
          await new Promise((r) => setTimeout(r, 300));
        }
      }
      throw new Error('whisper-server did not start within 2 minutes.');
    })();
    this.whisper = entry;
    entry.ready.catch(() => {
      if (this.whisper === entry) this.stopWhisper();
    });
    return entry.ready;
  }

  // 停止 whisper-server
  private stopWhisper(): void {
    const w = this.whisper;
    this.whisper = null;
    if (w?.proc) killTree(w.proc.pid);
  }

  // 转写 WAV
  async transcribe(wav: Uint8Array): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
    if (!(wav instanceof Uint8Array) || !isWav(wav)) return { ok: false, error: 'The recording is not a WAV file.' };
    if (wav.length > MAX_WAV_BYTES) {
      return { ok: false, error: 'The recording is too long (about 25 minutes at most).' };
    }
    const server = await this.whisperServerPath();
    if (!server) {
      return {
        ok: false,
        error: 'whisper.cpp is not set up: download it in Settings ▸ Voice, or choose your whisper-server.',
      };
    }
    const model = this.whisperModelPath();
    if (!model) {
      return { ok: false, error: 'No speech model: download one in Settings ▸ Voice, or choose a ggml .bin file.' };
    }
    if (this.idle) clearTimeout(this.idle);
    try {
      const base = await this.startWhisper(server, model);
      const form = new FormData();
      form.append('file', new Blob([new Uint8Array(wav)], { type: 'audio/wav' }), 'speech.wav');
      form.append('response_format', 'json');
      form.append('temperature', '0.0');
      const f = this.deps.fetch ?? fetch;
      const res = await f(`${base}/inference`, {
        method: 'POST',
        body: form,
        signal: AbortSignal.timeout(10 * 60_000),
      });
      const body = await res.text();
      if (!res.ok) return { ok: false, error: `whisper-server answered ${res.status}: ${body.slice(0, 200)}` };
      let text = '';
      try {
        const j = JSON.parse(body) as { text?: unknown; error?: unknown };
        if (typeof j.error === 'string') return { ok: false, error: `whisper-server: ${j.error}` };
        text = typeof j.text === 'string' ? j.text : '';
      } catch {
        text = body;
      }
      return { ok: true, text: cleanTranscript(text) };
    } catch (error) {
      return { ok: false, error: (error as Error).message };
    } finally {
      this.idle = setTimeout(() => this.stopWhisper(), IDLE_MS);
      this.idle.unref?.();
    }
  }

  // 朗读文本
  async speak(id: string, text: string): Promise<{ ok: true } | { ok: false; error: string }> {
    const tool = await this.ttsTool();
    if (!tool) {
      return {
        ok: false,
        error: `llama-tts${EXE} is not next to llama-server${EXE} (build the llama-tts target too).`,
      };
    }
    const { model, vocoder } = this.ttsPaths();
    if (!model || !vocoder) {
      return {
        ok: false,
        error:
          'The read-aloud models are missing: download them in Settings ▸ Voice, or choose the OuteTTS and WavTokenizer files.',
      };
    }
    const parts = speechParts(speakableText(text).slice(0, MAX_SPEAK_CHARS));
    if (parts.length === 0) return { ok: false, error: 'There is nothing to read aloud.' };
    this.stopSpeaking();
    const me = { id, proc: null as ChildProcess | null, stopped: false };
    this.speaking = me;
    const dir = await fs.mkdtemp(join(tmpdir(), 'local-tts-'));
    try {
      for (let i = 0; i < parts.length; i += 1) {
        if (me.stopped) break;
        const out = join(dir, `part-${i}.wav`);
        const env: NodeJS.ProcessEnv = { ...process.env };
        const gpu = this.deps.settings().ttsGpuLayers;
        if (gpu === 0) env.CUDA_VISIBLE_DEVICES = '';
        let r = await this.runTts(me, tool, ttsArgs(model, vocoder, parts[i], out, gpu), dir, env);
        // 不支持 -o 的旧版本：去掉 -o 再跑一次（输出 output.wav）
        if (r.code !== 0 && !me.stopped && /(invalid|unknown) argument.*-o\b|error: invalid argument: -o/i.test(r.tail)) {
          const args = ttsArgs(model, vocoder, parts[i], out, gpu);
          args.splice(args.indexOf('-o'), 2);
          r = await this.runTts(me, tool, args, dir, env);
        }
        if (me.stopped) break;
        const file = existsSync(out) ? out : existsSync(join(dir, 'output.wav')) ? join(dir, 'output.wav') : null;
        if (r.code !== 0 || !file) {
          return {
            ok: false,
            error: `llama-tts failed (exit code ${r.code})${r.tail ? `: ${r.tail.slice(0, 300)}` : '.'}`,
          };
        }
        const wav = new Uint8Array(await fs.readFile(file));
        await fs.rm(file, { force: true });
        this.deps.onAudio({ id, part: i, wav, last: i === parts.length - 1 });
      }
      return { ok: true };
    } finally {
      if (this.speaking === me) this.speaking = null;
      await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  // 运行一次 llama-tts
  private async runTts(
    me: { proc: ChildProcess | null },
    tool: string,
    args: string[],
    dir: string,
    env: NodeJS.ProcessEnv,
  ): Promise<{ code: number | null; tail: string }> {
    const proc = this.spawn(tool, args, { cwd: dir, env });
    me.proc = proc;
    const r = await run(proc);
    me.proc = null;
    return r;
  }

  // 停止朗读
  stopSpeaking(): void {
    const s = this.speaking;
    if (!s) return;
    s.stopped = true;
    if (s.proc) killTree(s.proc.pid);
    this.speaking = null;
  }

  // 下载语音资源
  async get(what: VoiceGet): Promise<{ ok: true } | { ok: false; error: string }> {
    if (this.download) return { ok: false, error: 'A download is already running.' };
    const ctrl = new AbortController();
    const status: VoiceDownload = { what: '', done: 0, total: null };
    this.download = { status, ctrl };
    const progress = (done: number, total: number | null): void => {
      status.done = done;
      status.total = total;
      this.deps.onDownload({ ...status });
    };
    const f = this.deps.fetch ?? fetch;
    try {
      await fs.mkdir(this.modelsDir, { recursive: true });
      if (what?.kind === 'whisper-model') {
        const m = WHISPER_MODELS.find((x) => x.file === what.file);
        if (!m) throw new Error('Unknown speech model.');
        status.what = m.file;
        const info = await hfFileInfo(WHISPER_REPO, m.file, f, ctrl.signal);
        await downloadFile({
          url: info.url,
          dest: join(this.modelsDir, m.file),
          sha256: info.sha256,
          size: m.size,
          onProgress: progress,
          signal: ctrl.signal,
          fetch: f,
        });
      } else if (what?.kind === 'tts') {
        for (const spec of [TTS_FILES.model, TTS_FILES.vocoder]) {
          const dest = join(this.modelsDir, spec.file);
          if (existsSync(dest)) continue;
          status.what = spec.file;
          const info = await hfFileInfo(spec.repo, spec.file, f, ctrl.signal);
          await downloadFile({
            url: info.url,
            dest,
            sha256: info.sha256,
            size: spec.size,
            onProgress: progress,
            signal: ctrl.signal,
            fetch: f,
          });
        }
      } else if (what?.kind === 'whisper-build') {
        if (process.platform !== 'win32' && !this.deps.unzip) {
          throw new Error('The whisper.cpp download is for Windows.');
        }
        status.what = 'whisper.cpp';
        const res = await f('https://api.github.com/repos/ggml-org/whisper.cpp/releases/latest', {
          signal: ctrl.signal,
          headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'local-llm' },
        }).catch(() => null);
        const gpu = what.gpu === true;
        let asset = null as ReturnType<typeof pickWhisperAsset>;
        let tag = '';
        if (res && res.ok) {
          const rel = (await res.json()) as {
            tag_name?: string;
            assets?: { name: string; browser_download_url: string; size: number; digest?: string | null }[];
          };
          tag = String(rel.tag_name ?? '');
          asset = pickWhisperAsset(rel.assets ?? [], gpu);
        }
        // API 限流、返回非 JSON 或最新 tag 未附带预编译 zip 时，回退到 release 网页公开资产列表
        if (!asset) {
          const candidates = [tag, 'v1.7.6', 'v1.7.5'].filter(Boolean);
          for (const t of candidates) {
            try {
              const r2 = await f(
                `https://github.com/ggml-org/whisper.cpp/releases/expanded_assets/${encodeURIComponent(t)}`,
                { signal: ctrl.signal, headers: { 'User-Agent': 'local-llm' } },
              );
              if (!r2.ok) continue;
              const parsed = parseWhisperExpandedAssets(await r2.text(), gpu, t);
              if (parsed) {
                asset = parsed;
                tag = t;
                break;
              }
            } catch {
              // 尝试下一个候选版本
            }
          }
        }
        if (!asset || !tag) {
          throw new Error(`No downloadable whisper.cpp ${gpu ? 'CUDA' : 'CPU'} Windows build found on GitHub.`);
        }
        const root = join(this.deps.dataDir, 'whisper');
        await fs.mkdir(root, { recursive: true });
        const zip = join(root, asset.name);
        status.what = asset.name;
        await downloadFile({
          url: asset.url,
          dest: zip,
          sha256: asset.sha256,
          size: asset.size,
          onProgress: progress,
          signal: ctrl.signal,
          fetch: f,
        });
        const into = join(root, `${tag}-${gpu ? 'cuda' : 'cpu'}`);
        const tmp = `${into}.${randomBytes(3).toString('hex')}.tmp`;
        await fs.mkdir(tmp, { recursive: true });
        try {
          await (this.deps.unzip ?? tarUnzip)(zip, tmp);
          if (!(await findFile(tmp, `whisper-server${EXE}`))) {
            throw new Error('The whisper.cpp download has no whisper-server.');
          }
          await fs.rm(into, { recursive: true, force: true });
          await fs.rename(tmp, into);
        } finally {
          await fs.rm(tmp, { recursive: true, force: true }).catch(() => undefined);
          await fs.rm(zip, { force: true }).catch(() => undefined);
        }
        this.stopWhisper();
      } else {
        throw new Error('Unknown download.');
      }
      this.download = null;
      this.deps.onDownload(null);
      return { ok: true };
    } catch (error) {
      const message = ctrl.signal.aborted ? 'The download was stopped.' : (error as Error).message;
      this.download = null;
      this.deps.onDownload({ ...status, error: message });
      return { ok: false, error: message };
    }
  }

  // 取消下载
  cancelGet(): void {
    this.download?.ctrl.abort();
  }

  // 释放资源
  dispose(): void {
    this.stopWhisper();
    this.stopSpeaking();
    this.download?.ctrl.abort();
  }
}

// 用 Windows 自带 tar.exe 解压 zip
async function tarUnzip(zip: string, dir: string): Promise<void> {
  const tar = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe');
  const proc = spawn(tar, ['-xf', zip, '-C', dir], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  const r = await run(proc);
  if (r.code !== 0) throw new Error(`Could not unpack ${zip}: ${r.tail}`);
}
