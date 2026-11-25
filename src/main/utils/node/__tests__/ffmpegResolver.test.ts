/**
 * ffmpegResolver.test — FFmpeg 运行时解析优先级测试
 * 覆盖：环境变量优先、Filee 转换内核引擎目录次之（不随包分发内置二进制）。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** 需要保存并恢复的环境变量键 */
const ENV_KEYS = [
  'YUNA_FFMPEG_PATH',
  'FFMPEG_PATH',
  'YUNA_FFPROBE_PATH',
  'FFPROBE_PATH',
  'LOCALAPPDATA',
  'XDG_DATA_HOME',
  'HOME',
] as const;

/** 保存的环境变量快照 */
let envSnapshot: Record<string, string | undefined> = {};
/** 临时目录列表（测试后清理） */
const tempDirs: string[] = [];

/** 创建临时目录 */
function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-ffmpeg-resolver-'));
  tempDirs.push(dir);
  return dir;
}

/** 平台对应的 Filee 引擎根目录（与 resolver 同口径） */
function engineRootFor(baseDir: string): string {
  if (process.platform === 'win32') {
    return path.join(baseDir, 'Filee', 'engines');
  }
  if (process.platform === 'darwin') {
    return path.join(baseDir, 'Library', 'Application Support', 'Filee', 'engines');
  }
  return path.join(baseDir, 'Filee', 'engines');
}

/** 把 Filee 引擎目录重定向到临时目录 */
function redirectFileeEngineDir(baseDir: string): void {
  if (process.platform === 'win32') {
    process.env.LOCALAPPDATA = baseDir;
    return;
  }
  if (process.platform === 'darwin') {
    process.env.HOME = baseDir;
    return;
  }
  process.env.XDG_DATA_HOME = baseDir;
}

/** 二进制文件名（Windows 带 .exe） */
function binaryName(base: 'ffmpeg' | 'ffprobe'): string {
  return process.platform === 'win32' ? `${base}.exe` : base;
}

/** 在 Filee 引擎目录放置 ffmpeg/ffprobe 假二进制 */
function seedFileeEngines(baseDir: string): { ffmpeg: string; ffprobe: string } {
  const engineDir = path.join(engineRootFor(baseDir), 'ffmpeg', 'bin');
  fs.mkdirSync(engineDir, { recursive: true });
  const ffmpeg = path.join(engineDir, binaryName('ffmpeg'));
  const ffprobe = path.join(engineDir, binaryName('ffprobe'));
  fs.writeFileSync(ffmpeg, '');
  fs.writeFileSync(ffprobe, '');
  return { ffmpeg, ffprobe };
}

/** 在本地模型目录放置 ffmpeg/ffprobe 假二进制 */
function seedLocalModelFfmpeg(rootDir: string): { ffmpeg: string; ffprobe: string } {
  const binDir = path.join(rootDir, 'N-test', 'bin');
  fs.mkdirSync(binDir, { recursive: true });
  const ffmpeg = path.join(binDir, binaryName('ffmpeg'));
  const ffprobe = path.join(binDir, binaryName('ffprobe'));
  fs.writeFileSync(ffmpeg, '');
  fs.writeFileSync(ffprobe, '');
  return { ffmpeg, ffprobe };
}

/** 清空二进制相关环境变量 */
function clearBinaryEnv(): void {
  for (const key of ['YUNA_FFMPEG_PATH', 'FFMPEG_PATH', 'YUNA_FFPROBE_PATH', 'FFPROBE_PATH'] as const) {
    delete process.env[key];
  }
}

beforeEach(() => {
  envSnapshot = {};
  for (const key of ENV_KEYS) {
    envSnapshot[key] = process.env[key];
  }
  clearBinaryEnv();
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    const value = envSnapshot[key];
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  jest.resetModules();
});

describe('resolveFfmpegRuntime', () => {
  it('环境变量优先于 Filee 引擎目录', async () => {
    const fileeBase = makeTempDir();
    seedFileeEngines(fileeBase);
    redirectFileeEngineDir(fileeBase);
    const overrideDir = makeTempDir();
    const overrideFfmpeg = path.join(overrideDir, binaryName('ffmpeg'));
    const overrideFfprobe = path.join(overrideDir, binaryName('ffprobe'));
    fs.writeFileSync(overrideFfmpeg, '');
    fs.writeFileSync(overrideFfprobe, '');
    process.env.YUNA_FFMPEG_PATH = overrideFfmpeg;
    process.env.YUNA_FFPROBE_PATH = overrideFfprobe;

    jest.resetModules();
    const { resolveFfmpegRuntime } = (await import('../ffmpegResolver')) as typeof import('../ffmpegResolver');
    const runtime = resolveFfmpegRuntime();
    expect(runtime.source).toBe('env');
    expect(runtime.ffmpegPath).toBe(overrideFfmpeg);
    expect(runtime.ffprobePath).toBe(overrideFfprobe);
    expect(runtime.available).toBe(true);
  });

  it('未设置环境变量时复用 Filee 转换内核引擎', async () => {
    const fileeBase = makeTempDir();
    const seeded = seedFileeEngines(fileeBase);
    redirectFileeEngineDir(fileeBase);

    jest.resetModules();
    const { resolveFfmpegRuntime } = (await import('../ffmpegResolver')) as typeof import('../ffmpegResolver');
    const runtime = resolveFfmpegRuntime();
    expect(runtime.source).toBe('filee-engine');
    expect(runtime.ffmpegPath).toBe(seeded.ffmpeg);
    expect(runtime.ffprobePath).toBe(seeded.ffprobe);
    expect(runtime.available).toBe(true);
  });

  it('本地模型目录优先于 Filee 引擎目录', async () => {
    const fileeBase = makeTempDir();
    seedFileeEngines(fileeBase);
    redirectFileeEngineDir(fileeBase);
    const localRoot = makeTempDir();
    const seeded = seedLocalModelFfmpeg(localRoot);

    jest.resetModules();
    const resolver = (await import('../ffmpegResolver')) as typeof import('../ffmpegResolver');
    resolver.setLocalModelFfmpegRoot(localRoot);
    const runtime = resolver.resolveFfmpegRuntime();
    expect(runtime.source).toBe('local-model');
    expect(runtime.ffmpegPath).toBe(seeded.ffmpeg);
    expect(runtime.ffprobePath).toBe(seeded.ffprobe);
  });

  it('环境变量仍优先于本地模型目录', async () => {
    const localRoot = makeTempDir();
    seedLocalModelFfmpeg(localRoot);
    const overrideDir = makeTempDir();
    const overrideFfmpeg = path.join(overrideDir, binaryName('ffmpeg'));
    fs.writeFileSync(overrideFfmpeg, '');
    process.env.YUNA_FFMPEG_PATH = overrideFfmpeg;

    jest.resetModules();
    const resolver = (await import('../ffmpegResolver')) as typeof import('../ffmpegResolver');
    resolver.setLocalModelFfmpegRoot(localRoot);
    const runtime = resolver.resolveFfmpegRuntime();
    expect(runtime.source).toBe('env');
    expect(runtime.ffmpegPath).toBe(overrideFfmpeg);
  });
});
