/**
 * RAG 的嵌入模型：单独起一个 llama-server（--embedding），默认 CPU；首次使用时启动、空闲 5 分钟后停止。
 */
import { spawn, type ChildProcess } from 'node:child_process';
import net from 'node:net';
import { basename } from 'node:path';
import { terminateLocalLlmProcessTree } from './LocalLlmProcessTree';

export const EMBED_BATCH = 16;
const IDLE_MS = 5 * 60_000;
const START_TIMEOUT_MS = 180_000;

// 嵌入器接口
export interface Embedder {
  embed(texts: string[], signal?: AbortSignal): Promise<Float32Array[]>;
  name(): string | null;
  dispose(): void;
}

// 服务嵌入器依赖
export interface ServerEmbedderDeps {
  resolveExe: () => Promise<string>;
  // 嵌入模型文件与设置；null = 未选择
  model: () => { path: string; gpuLayers: number } | null;
  spawnProcess?: (cmd: string, args: string[], env: NodeJS.ProcessEnv) => ChildProcess;
  fetch?: typeof fetch;
  log?: (line: string) => void;
}

// 归一化为单位向量
export function normalize(v: number[]): Float32Array {
  let n = 0;
  for (const x of v) n += x * x;
  const s = n > 0 ? 1 / Math.sqrt(n) : 0;
  return Float32Array.from(v, (x) => x * s);
}

// 嵌入服务的 llama-server 参数
export function embedServerArgs(model: string, port: number, gpuLayers: number): string[] {
  return [
    '-m',
    model,
    '--embedding',
    '--host',
    '127.0.0.1',
    '--port',
    String(port),
    '--n-gpu-layers',
    String(gpuLayers),
    '-c',
    '8192',
    '-b',
    '8192',
    '-ub',
    '8192',
    '--parallel',
    '1',
  ];
}

// 取空闲端口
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

// 服务嵌入器
export class ServerEmbedder implements Embedder {
  private proc: ChildProcess | null = null;
  private running: { key: string; ready: Promise<string> } | null = null;
  private idle: NodeJS.Timeout | null = null;
  private busy = 0;
  private tail: string[] = [];

  constructor(private readonly deps: ServerEmbedderDeps) {}

  // 当前模型名
  name(): string | null {
    const m = this.deps.model();
    return m ? basename(m.path).replace(/\.gguf$/i, '') : null;
  }

  // 启动（同配置复用）
  private start(model: { path: string; gpuLayers: number }): Promise<string> {
    const key = `${model.path}|${model.gpuLayers}`;
    if (this.running?.key === key) return this.running.ready;
    this.dispose();
    const ready = (async () => {
      const exe = await this.deps.resolveExe();
      const port = await freePort();
      const env: NodeJS.ProcessEnv = { ...process.env };
      // 仅 CPU：隐藏 GPU，避免占显存
      if (model.gpuLayers === 0) env.CUDA_VISIBLE_DEVICES = '';
      const args = embedServerArgs(model.path, port, model.gpuLayers);
      this.deps.log?.(`$ ${exe} ${args.join(' ')}`);
      const proc = this.deps.spawnProcess
        ? this.deps.spawnProcess(exe, args, env)
        : spawn(exe, args, { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      this.proc = proc;
      this.tail = [];
      const keep = (d: Buffer | string): void => {
        for (const l of String(d).split(/\r?\n/)) if (l.trim()) this.tail.push(l);
        if (this.tail.length > 12) this.tail.splice(0, this.tail.length - 12);
      };
      proc.stdout?.on('data', keep);
      proc.stderr?.on('data', keep);
      let exited: string | null = null;
      proc.once('exit', (code) => {
        exited = `The embedding server ended (exit code ${code}). ${this.tail.slice(-3).join(' ')}`.trim();
        if (this.proc === proc) {
          this.proc = null;
          this.running = null;
        }
      });
      proc.once('error', (error) => {
        exited = `The embedding server could not start: ${error.message}`;
      });
      const base = `http://127.0.0.1:${port}`;
      const f = this.deps.fetch ?? fetch;
      const until = Date.now() + START_TIMEOUT_MS;
      while (Date.now() < until) {
        if (exited) throw new Error(exited);
        try {
          const r = await f(`${base}/health`, { signal: AbortSignal.timeout(2000) });
          if (r.ok) return base;
        } catch {
          // 尚未就绪
        }
        await new Promise((r) => setTimeout(r, 300));
      }
      throw new Error('The embedding server did not start within 3 minutes.');
    })();
    this.running = { key, ready };
    ready.catch(() => {
      if (this.running?.ready === ready) this.dispose();
    });
    return ready;
  }

  // 计算嵌入（单位向量，顺序与输入一致）
  async embed(texts: string[], signal?: AbortSignal): Promise<Float32Array[]> {
    const model = this.deps.model();
    if (!model) {
      throw new Error('Choose an embedding model in Settings ▸ Document folders first.');
    }
    this.busy += 1;
    if (this.idle) clearTimeout(this.idle);
    try {
      const base = await this.start(model);
      const f = this.deps.fetch ?? fetch;
      const out: Float32Array[] = [];
      for (let i = 0; i < texts.length; i += EMBED_BATCH) {
        signal?.throwIfAborted();
        const batch = texts.slice(i, i + EMBED_BATCH);
        const res = await f(`${base}/v1/embeddings`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ input: batch, encoding_format: 'float' }),
          signal,
        });
        if (!res.ok) {
          throw new Error(
            `The embedding server answered ${res.status}: ${(await res.text()).slice(0, 300)}`,
          );
        }
        const j = (await res.json()) as { data?: { index?: number; embedding?: number[] }[] };
        const data = [...(j.data ?? [])].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
        if (data.length !== batch.length || data.some((d) => !Array.isArray(d.embedding))) {
          throw new Error(
            'The embedding server gave an unexpected answer. Is the chosen model an embedding model?',
          );
        }
        for (const d of data) out.push(normalize(d.embedding ?? []));
      }
      return out;
    } finally {
      this.busy -= 1;
      if (this.busy === 0) {
        this.idle = setTimeout(() => this.dispose(), IDLE_MS);
        this.idle.unref?.();
      }
    }
  }

  // 停止服务
  dispose(): void {
    if (this.idle) clearTimeout(this.idle);
    this.idle = null;
    const p = this.proc;
    this.proc = null;
    this.running = null;
    if (p?.pid) void terminateLocalLlmProcessTree({ pid: p.pid }).catch(() => undefined);
  }
}
