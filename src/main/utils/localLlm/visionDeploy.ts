/**
 * 视觉模型部署配对与视频抽帧工具（ffmpeg 抽帧生成时间戳标注的多图序列）。
 */
import { execFile } from 'node:child_process';
import fsSync from 'node:fs';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { VisionFrameItem } from '../../../shared/localLlm/vision';

// 输入的仓库文件简要结构
export interface RepoGgufEntry {
  name: string;
  sizeBytes: number | null;
  sha256?: string | null;
  downloaded?: boolean;
}

// 允许的本地视频扩展名
export const VIDEO_EXTENSIONS = new Set(['mp4', 'mkv', 'mov', 'avi', 'webm', 'flv', 'wmv', 'm4v']);
// 允许的图片扩展名
export const IMAGE_MIME_MAP: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
};

// 从仓库文件列表中挑选主权重与配套 mmproj 投影器
export function selectVisionFilePair<T extends RepoGgufEntry>(files: T[]): {
  main: T | null;
  mmproj: T | null;
} {
  const all = files.filter((f) => /\.gguf$/i.test(f.name));
  const mmprojs = all.filter((f) => /mmproj/i.test(path.basename(f.name)));
  const mains = all.filter((f) => !/mmproj/i.test(path.basename(f.name)));
  // 主权重优先 Q4_K_M，其次 Q4_K_S / Q8_0，最后取最小文件
  const pickMain = (): T | null => {
    if (!mains.length) return null;
    for (const q of ['Q4_K_M', 'Q4_K_S', 'Q5_K_M', 'Q8_0']) {
      const hit = mains.find((f) => f.name.toUpperCase().includes(q));
      if (hit) return hit;
    }
    return [...mains].sort((a, b) => (a.sizeBytes ?? 1e12) - (b.sizeBytes ?? 1e12))[0];
  };
  // mmproj 优先 f16，其次 Q8_0 / bf16
  const pickMmproj = (): T | null => {
    if (!mmprojs.length) return null;
    for (const q of ['f16', 'F16', 'Q8_0']) {
      const hit = mmprojs.find((f) => f.name.includes(q));
      if (hit) return hit;
    }
    return mmprojs[0];
  };
  return { main: pickMain(), mmproj: pickMmproj() };
}

// 将秒数格式化为 mm:ss 时间标签
export function formatFrameTime(sec: number): string {
  const safe = Math.max(0, sec);
  const m = Math.floor(safe / 60);
  const s = Math.floor(safe % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

// 从 ffmpeg -i 的 stderr 文本中解析视频时长（秒），无则 0
export function parseFfmpegDuration(text: string): number {
  const m = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(text);
  if (!m) return 0;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

// 计算均匀采样的时间点（避开正片头黑帧，取每段中点）
export function computeSampleTimes(durationSec: number, count: number): number[] {
  const n = Math.max(1, Math.min(Math.floor(count) || 8, 32));
  const dur = durationSec > 0 ? durationSec : n * 1;
  const times: number[] = [];
  for (let i = 0; i < n; i += 1) {
    const t = ((i + 0.5) / n) * dur;
    times.push(Math.max(0, Math.min(t, Math.max(0, dur - 0.05))));
  }
  return times;
}

// 子进程执行包装（可注入测试）
export type ExecFn = (cmd: string, args: string[], timeoutMs: number) => Promise<{ stdout: string; stderr: string }>;

const defaultExec: ExecFn = (cmd, args, timeoutMs) =>
  new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout: timeoutMs, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      // ffmpeg -i 无输出参数时退出码非 0 属正常，stderr 里有 Duration；抽帧非 0 码且无产出文件才判失败
      if (err) {
        const e = err as Error & { stdout?: string; stderr?: string };
        reject(Object.assign(e, { stderrText: stderr || e.stderr || '', stdoutText: stdout || '' }));
        return;
      }
      resolve({ stdout: stdout || '', stderr: stderr || '' });
    });
  });

// 从视频中均匀抽取指定数量帧并转 JPEG dataURL，临时文件用完即删
export async function extractVideoFrames(input: {
  videoPath: string;
  frameCount?: number;
  ffmpegPath: string;
  exec?: ExecFn;
}): Promise<{ durationSec: number; frames: VisionFrameItem[] }> {
  const ext = path.extname(input.videoPath).slice(1).toLowerCase();
  if (!VIDEO_EXTENSIONS.has(ext)) {
    throw new Error('unsupported_video_extension');
  }
  const stat = await fs.stat(input.videoPath).catch(() => null);
  if (!stat || !stat.isFile()) {
    throw new Error('video_file_not_found');
  }
  const exec = input.exec ?? defaultExec;
  let durationSec = 0;
  try {
    await exec(input.ffmpegPath, ['-hide_banner', '-i', input.videoPath], 10_000);
  } catch (e) {
    durationSec = parseFfmpegDuration((e as { stderrText?: string }).stderrText ?? '');
  }
  const count = Math.max(1, Math.min(input.frameCount ?? 8, 32));
  const times = computeSampleTimes(durationSec, count);
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'local-vision-'));
  const frames: VisionFrameItem[] = [];
  let firstFrameError: string | null = null;
  try {
    for (let i = 0; i < times.length; i += 1) {
      const outFile = path.join(tmpDir, `frame-${i}.jpg`);
      try {
        await exec(
          input.ffmpegPath,
          ['-ss', times[i].toFixed(2), '-i', input.videoPath, '-frames:v', '1', '-vf', 'scale=768:-2', '-q:v', '4', '-update', '1', '-y', outFile],
          20_000,
        );
      } catch (e) {
        // 某一帧解码失败跳过该帧，继续取其余帧；记录首帧错误用于最终报错诊断
        if (!firstFrameError) {
          const info = e as Error & { stderrText?: string };
          firstFrameError = (info.stderrText ? info.stderrText.slice(-200).trim() : info.message) || info.name || 'unknown';
        }
        continue;
      }
      const exists = await fs.stat(outFile).then((s) => s.isFile()).catch(() => false);
      if (!exists) continue;
      const data = await fs.readFile(outFile);
      frames.push({
        index: i,
        timeSec: Math.round(times[i] * 10) / 10,
        timeLabel: formatFrameTime(times[i]),
        dataUrl: `data:image/jpeg;base64,${data.toString('base64')}`,
      });
    }
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }
  if (frames.length === 0) {
    throw new Error(`video_no_frames_extracted: ${firstFrameError ?? 'ffmpeg returned no output'}`);
  }
  return { durationSec: Math.round(durationSec * 10) / 10, frames };
}

// 在 Windows WinGet 常见安装目录下浅层查找 ffmpeg.exe（不遍历全盘）
export function findWinGetFfmpegExe(localAppData: string | undefined = process.env.LOCALAPPDATA): string | null {
  if (!localAppData) return null;
  const packagesDir = path.join(localAppData, 'Microsoft', 'WinGet', 'Packages');
  try {
    const entries = fsSync.readdirSync(packagesDir, { withFileTypes: true });
    for (const e of entries) {
      if (!e.isDirectory() || !/Gyan\.FFmpeg|FFmpeg/i.test(e.name)) continue;
      const pkgRoot = path.join(packagesDir, e.name);
      // 直接在包目录 bin 或子目录 bin 下找
      const direct = path.join(pkgRoot, 'bin', 'ffmpeg.exe');
      if (fsSync.existsSync(direct)) return direct;
      for (const sub of fsSync.readdirSync(pkgRoot, { withFileTypes: true })) {
        if (!sub.isDirectory()) continue;
        const candidate = path.join(pkgRoot, sub.name, 'bin', 'ffmpeg.exe');
        if (fsSync.existsSync(candidate)) return candidate;
      }
    }
  } catch {
    return null;
  }
  return null;
}

// 解析视觉视频抽帧可用的 ffmpeg 路径（环境变量 → 系统 PATH → WinGet 目录 → 常见系统路径）
export function resolveVisionFfmpegExe(deps?: {
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  exists?: (target: string) => boolean;
  localAppData?: string;
}): string | null {
  const env = deps?.env ?? process.env;
  const platform = deps?.platform ?? process.platform;
  const exists = deps?.exists ?? ((target: string) => fsSync.existsSync(target));
  for (const key of ['YUNA_FFMPEG_PATH', 'FFMPEG_PATH']) {
    const v = env[key]?.trim();
    if (v && exists(v)) return v;
  }
  const exeName = platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
  const pathValue = Object.entries(env).find(([k]) => k.toLowerCase() === 'path')?.[1] ?? '';
  for (const dir of pathValue.split(path.delimiter).map((d) => d.trim().replace(/^"|"$/g, '')).filter(Boolean)) {
    const candidate = path.join(dir, exeName);
    if (exists(candidate)) return candidate;
  }
  if (platform === 'win32') {
    const fromWinGet = findWinGetFfmpegExe(deps?.localAppData);
    if (fromWinGet) return fromWinGet;
  }
  for (const candidate of ['/usr/local/bin/ffmpeg', '/usr/bin/ffmpeg', '/opt/homebrew/bin/ffmpeg']) {
    if (exists(candidate)) return candidate;
  }
  return null;
}
