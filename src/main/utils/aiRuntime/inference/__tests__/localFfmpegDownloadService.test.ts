// info 本地 FFmpeg 下载服务测试：就绪判定、校验失败回滚与移除刷新
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { FFMPEG_RUNTIME_VERSION, type LocalFfmpegSpec } from '../../../../../shared/ide/localFfmpegRuntime';
import {
  LocalFfmpegDownloadService,
  type LocalFfmpegDownloadDeps,
} from '../localFfmpegDownloadService';

/** 单归档平台样例 */
const SPEC: LocalFfmpegSpec = {
  key: 'win32-x64',
  approxSizeMb: 1,
  archives: [
    {
      fileName: 'ffmpeg-test.zip',
      url: 'https://example.com/ffmpeg-test.zip',
      mirror: 'github',
      sha256: 'a'.repeat(64),
      minBytes: 1,
    },
  ],
};

/** 临时目录列表（用例后清理） */
const tempDirs: string[] = [];

/** 创建临时根目录 */
function makeRoot(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-local-ffmpeg-'));
  tempDirs.push(dir);
  return dir;
}

/** 二进制文件名（Windows 带扩展名） */
function binaryName(base: 'ffmpeg' | 'ffprobe'): string {
  return process.platform === 'win32' ? `${base}.exe` : base;
}

/** 构造测试依赖 */
function buildDeps(root: string, overrides: Partial<LocalFfmpegDownloadDeps> = {}) {
  const deps = {
    download: jest.fn(async ({ dest }: { dest: string }) => {
      fs.writeFileSync(dest, 'archive');
    }),
    verifySha256: jest.fn(async () => true),
    extract: jest.fn(async (_archive: string, destDir: string) => {
      const binDir = path.join(destDir, 'pkg', 'bin');
      fs.mkdirSync(binDir, { recursive: true });
      fs.writeFileSync(path.join(binDir, binaryName('ffmpeg')), 'bin');
      fs.writeFileSync(path.join(binDir, binaryName('ffprobe')), 'bin');
    }),
    verifyBinaries: jest.fn(async () => ({
      status: 'unverified' as const,
      message: '未提供摘要，功能探测通过',
      ffmpeg: null,
      ffprobe: null,
    })),
    resolveSpec: jest.fn(() => SPEC),
    rootDir: () => root,
    applyRuntime: jest.fn(),
    ...overrides,
  };
  return deps;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  jest.clearAllMocks();
});

describe('LocalFfmpegDownloadService', () => {
  it('下载成功后写就绪标记、保留二进制并刷新全局路径', async () => {
    const root = makeRoot();
    const deps = buildDeps(root);
    const service = new LocalFfmpegDownloadService(deps);

    expect(service.getStatus()).toBe('not_downloaded');
    await service.download();

    expect(service.getStatus()).toBe('ready');
    expect(deps.applyRuntime).toHaveBeenCalledTimes(1);
    const versionDir = path.join(root, FFMPEG_RUNTIME_VERSION);
    expect(fs.existsSync(path.join(versionDir, '.ready.json'))).toBe(true);
    expect(fs.existsSync(path.join(versionDir, 'bin', binaryName('ffmpeg')))).toBe(true);
    expect(fs.existsSync(path.join(versionDir, 'bin', binaryName('ffprobe')))).toBe(true);
  });

  it('摘要不一致时失败并清理半成品', async () => {
    const root = makeRoot();
    const deps = buildDeps(root, { verifySha256: jest.fn(async () => false) });
    const service = new LocalFfmpegDownloadService(deps);

    await expect(service.download()).rejects.toThrow(/SHA-256/);

    expect(service.getStatus()).toBe('error');
    expect(fs.existsSync(path.join(root, FFMPEG_RUNTIME_VERSION))).toBe(false);
    expect(deps.applyRuntime).not.toHaveBeenCalled();
  });

  it('平台无对应资产时标记 unsupported 并拒绝下载', async () => {
    const root = makeRoot();
    const deps = buildDeps(root, { resolveSpec: jest.fn(() => null) });
    const service = new LocalFfmpegDownloadService(deps);

    expect(service.getStatus()).toBe('unsupported');
    await expect(service.download()).rejects.toThrow(/not supported/);
    expect(deps.download).not.toHaveBeenCalled();
  });

  it('移除后回到未下载并再次刷新全局路径', async () => {
    const root = makeRoot();
    const deps = buildDeps(root);
    const service = new LocalFfmpegDownloadService(deps);
    await service.download();

    const result = await service.remove();

    expect(result.removed).toBe(true);
    expect(service.getStatus()).toBe('not_downloaded');
    expect(deps.applyRuntime).toHaveBeenCalledTimes(2);
  });
});
