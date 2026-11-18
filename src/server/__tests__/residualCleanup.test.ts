/**
 * @jest-environment node
 */
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MEDIA_TEMP_PREFIX } from '../core/media';
import { collectActiveControlFiles } from '../cleanup/aria2Control';
import { createResidualCleanupService } from '../cleanup/service';
import type {
  ResidualCleanupConfig,
  ResidualCleanupSummary,
} from '../cleanup/types';

/** 一天毫秒数 */
const DAY = 24 * 60 * 60 * 1000;

/** 固定当前时间 */
const NOW = Date.parse('2026-06-01T00:00:00Z');

/** 过期时间 */
const OLD = new Date(NOW - 30 * DAY);

/** 最近时间 */
const RECENT = new Date(NOW - 1 * DAY);

/** 测试根目录 */
let base = '';
/** 临时目录根 */
let tempRoot = '';
/** 下载目录 */
let download = '';
/** 日志目录 */
let logDir = '';
/** 插件根目录 */
let pluginBase = '';

/** 测试服务选项 */
interface ServiceOptions {
  /** 配置覆盖 */
  config?: Partial<ResidualCleanupConfig>;
  /** 活动媒体临时目录 */
  activeMedia?: string[];
  /** 活动控制文件 */
  activeControls?: string[];
  /** 无法推导控制文件的保守目录 */
  activeControlDirs?: string[];
  /** 已安装插件目录 */
  installed?: string[];
  /** 控制文件查询是否失败 */
  controlError?: boolean;
}

/**
 * 写入文件并按需设置时间
 * @param target 文件路径
 * @param old 是否设为过期
 */
const writeFile = async (target: string, old: boolean): Promise<void> => {
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, 'x');
  if (old) {
    await fs.utimes(target, OLD, OLD);
    await fs.utimes(path.dirname(target), OLD, OLD).catch(() => undefined);
  }
};

/**
 * 创建符号链接
 * @param target 目标路径
 * @param link 链接路径
 * @param kind 链接类型
 * @returns 是否创建成功
 */
const createLink = async (
  target: string,
  link: string,
  kind: 'file' | 'dir',
): Promise<boolean> => {
  try {
    const type = kind === 'dir' && process.platform === 'win32' ? 'junction' : kind;
    await fs.symlink(target, link, type);
    return true;
  } catch {
    return false;
  }
};

/**
 * 生成基础配置
 * @returns 清理配置
 */
const baseConfig = (): ResidualCleanupConfig => ({
  enabled: true,
  retentionMs: 7 * DAY,
  intervalMs: 60 * 1000,
  downloadDirs: [download],
  logFile: path.join(logDir, 'server.log'),
  pluginBaseDir: pluginBase,
  tempRoot,
  tempPrefix: MEDIA_TEMP_PREFIX,
});

/**
 * 执行一次清理
 * @param options 服务选项
 * @returns 清理汇总
 */
const runCleanup = async (
  options: ServiceOptions = {},
): Promise<ResidualCleanupSummary> => {
  const service = createResidualCleanupService({
    config: { ...baseConfig(), ...options.config },
    now: () => NOW,
    listActiveMediaTempDirs: () => options.activeMedia ?? [],
    listActiveControlProtection: async () => {
      if (options.controlError) {
        throw new Error('rpc down');
      }
      return {
        files: options.activeControls ?? [],
        dirs: options.activeControlDirs ?? [],
      };
    },
    listInstalledPackageDirs: () => options.installed ?? [],
  });
  return service.run('startup');
};

beforeEach(async () => {
  base = await fs.realpath(
    await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-residual-cleanup-')),
  );
  tempRoot = path.join(base, 'tmp');
  download = path.join(base, 'downloads');
  logDir = path.join(base, 'logs');
  pluginBase = path.join(base, 'plugins');
  await fs.mkdir(tempRoot, { recursive: true });
  await fs.mkdir(download, { recursive: true });
  await fs.mkdir(logDir, { recursive: true });
});

afterEach(async () => {
  await fs.rm(base, { recursive: true, force: true });
});

describe('下载中心残留清理', () => {
  it('仅删除过期媒体临时目录且保护活动任务目录', async () => {
    const oldDir = path.join(tempRoot, `${MEDIA_TEMP_PREFIX}old`);
    const recentDir = path.join(tempRoot, `${MEDIA_TEMP_PREFIX}recent`);
    const activeDir = path.join(tempRoot, `${MEDIA_TEMP_PREFIX}active`);
    await writeFile(path.join(oldDir, '.keep'), true);
    await writeFile(path.join(recentDir, '.keep'), true);
    await writeFile(path.join(activeDir, '.keep'), true);
    await fs.utimes(recentDir, RECENT, RECENT);

    const summary = await runCleanup({ activeMedia: [activeDir] });

    expect(existsSync(oldDir)).toBe(false);
    expect(existsSync(recentDir)).toBe(true);
    expect(existsSync(activeDir)).toBe(true);
    expect(summary.targets['media-temp'].removed).toBe(1);
  });

  it('保留活动任务的 aria2 控制文件，仅清理过期残留', async () => {
    const activePayload = path.join(download, 'movie.bin');
    const activeControl = `${activePayload}.aria2`;
    const staleControl = path.join(download, 'stale.bin.aria2');
    await writeFile(activePayload, true);
    await writeFile(activeControl, true);
    await writeFile(staleControl, true);

    await runCleanup({ activeControls: [activeControl] });

    expect(existsSync(activePayload)).toBe(true);
    expect(existsSync(activeControl)).toBe(true);
    expect(existsSync(staleControl)).toBe(false);
  });

  it('保护暂停与错误任务的控制文件', async () => {
    const pausedPayload = path.join(download, 'paused.bin');
    const errorPayload = path.join(download, 'error.bin');
    const completePayload = path.join(download, 'complete.bin');
    const source = {
      tellActive: async () => [],
      tellWaiting: async () => [],
      tellStopped: async () => [
        {
          gid: 'paused',
          status: 'paused',
          files: [{ path: pausedPayload }],
        },
        {
          gid: 'error',
          status: 'error',
          files: [{ path: errorPayload }],
        },
        {
          gid: 'complete',
          status: 'complete',
          files: [{ path: completePayload }],
        },
      ],
    };

    const files = await collectActiveControlFiles(source);

    expect(files).toContain(`${pausedPayload}.aria2`);
    expect(files).toContain(`${errorPayload}.aria2`);
    expect(files).not.toContain(`${completePayload}.aria2`);
  });

  it('元数据未就绪时保守跳过整目录', async () => {
    const staleControl = path.join(download, 'metadata-pending.bin.aria2');
    await writeFile(staleControl, true);

    await runCleanup({ activeControlDirs: [download] });

    expect(existsSync(staleControl)).toBe(true);
  });

  it('不跟随符号链接且不越过根目录', async () => {
    const external = path.join(base, 'external');
    const secret = path.join(external, 'secret.bin');
    await writeFile(secret, true);
    const mediaLink = path.join(tempRoot, `${MEDIA_TEMP_PREFIX}linked`);
    const controlLink = path.join(download, 'escape.bin.aria2');
    const mediaLinked = await createLink(external, mediaLink, 'dir');
    const controlLinked = await createLink(secret, controlLink, 'file');

    await runCleanup();

    expect(existsSync(secret)).toBe(true);
    if (mediaLinked) {
      expect(existsSync(mediaLink)).toBe(true);
    }
    if (controlLinked) {
      expect(existsSync(controlLink)).toBe(true);
    }
  });

  it('保留已安装插件包并清理过期版本与暂存目录', async () => {
    const packageRoot = path.join(pluginBase, 'packages');
    const oldVersion = path.join(packageRoot, 'plugin-a', '1.0.0');
    const installedVersion = path.join(packageRoot, 'plugin-b', '2.0.0');
    const recentVersion = path.join(packageRoot, 'plugin-c', '3.0.0');
    const oldStaging = path.join(pluginBase, '.staging', 'package-old');
    const recentStaging = path.join(pluginBase, '.staging', 'package-recent');
    await writeFile(path.join(oldVersion, 'plugin.json'), true);
    await writeFile(path.join(installedVersion, 'plugin.json'), true);
    await writeFile(path.join(recentVersion, 'plugin.json'), true);
    await writeFile(path.join(oldStaging, '.keep'), true);
    await writeFile(path.join(recentStaging, '.keep'), true);
    await fs.utimes(recentVersion, RECENT, RECENT);
    await fs.utimes(recentStaging, RECENT, RECENT);

    await runCleanup({ installed: [installedVersion] });

    expect(existsSync(oldVersion)).toBe(false);
    expect(existsSync(installedVersion)).toBe(true);
    expect(existsSync(recentVersion)).toBe(true);
    expect(existsSync(oldStaging)).toBe(false);
    expect(existsSync(recentStaging)).toBe(true);
  });

  it('清理过期轮转日志但保留当前日志与最新轮转', async () => {
    const current = path.join(logDir, 'server.log');
    const newest = `${current}.1`;
    const older = `${current}.2`;
    const oldest = `${current}.3`;
    await writeFile(current, true);
    await writeFile(newest, true);
    await writeFile(older, true);
    await writeFile(oldest, true);

    await runCleanup();

    expect(existsSync(current)).toBe(true);
    expect(existsSync(newest)).toBe(true);
    expect(existsSync(older)).toBe(false);
    expect(existsSync(oldest)).toBe(false);
  });

  it('控制文件查询失败时不阻断其他清理', async () => {
    const oldDir = path.join(tempRoot, `${MEDIA_TEMP_PREFIX}old`);
    await writeFile(path.join(oldDir, '.keep'), true);

    const summary = await runCleanup({ controlError: true });

    expect(existsSync(oldDir)).toBe(false);
    expect(summary.targets['aria2-control'].failed).toBe(1);
    expect(summary.errors).toContain('rpc down');
  });
});
