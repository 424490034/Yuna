/**
 * statsStoreLock — 统计存储文件的跨进程写锁（读不受锁阻塞）
 *
 * 锁语义：
 * - 写者以独占锁文件串行化，锁被占用时按超时（busy_timeout）等待；
 * - 锁文件超过陈旧阈值视为持有者崩溃遗留，可被回收后重试；
 * - 读者不获取写锁，直接读最后一次提交内容，不被在途写入阻塞；
 * - 释放仅删除自己持有的锁，避免误删被回收后的他人锁。
 */

import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import * as fsp from 'node:fs/promises';
import * as path from 'node:path';

/** 锁超时错误码 */
export const STATS_STORE_LOCK_TIMEOUT_CODE = 'STATS_STORE_LOCKED';

/** 默认锁等待超时（毫秒） */
export const DEFAULT_STATS_STORE_LOCK_TIMEOUT_MS = 5000;

/** 默认陈旧锁阈值（毫秒） */
export const DEFAULT_STATS_STORE_LOCK_STALE_MS = 30_000;

/** 默认重试间隔（毫秒） */
export const DEFAULT_STATS_STORE_LOCK_POLL_MS = 25;

/** 锁选项 */
export interface StatsStoreLockOptions {
  /** 等待超时（毫秒；缺省 5000） */
  timeoutMs?: number;
  /** 陈旧锁回收阈值（毫秒；缺省 30000） */
  staleMs?: number;
  /** 重试间隔（毫秒；缺省 25） */
  pollMs?: number;
  /** 时钟注入（测试用；缺省 Date.now） */
  now?: () => number;
  /** 休眠注入（测试用；缺省 setTimeout） */
  sleep?: (ms: number) => Promise<void>;
}

/** 锁句柄 */
export interface StatsStoreLockHandle {
  /** 锁文件路径 */
  readonly lockFile: string;
  /** 释放锁（幂等） */
  release(): Promise<void>;
}

/** 锁内容（pid/token 用于诊断与防误删） */
interface StatsStoreLockPayload {
  /** 持有进程 id */
  pid: number;
  /** 持有令牌 */
  token: string;
  /** 获取时刻 */
  at: number;
}

/** 锁超时错误 */
export class StatsStoreLockTimeoutError extends Error {
  /** 稳定错误码 */
  readonly code = STATS_STORE_LOCK_TIMEOUT_CODE;

  constructor(
    /** 锁文件路径 */
    readonly lockFile: string,
    /** 等待超时 */
    readonly timeoutMs: number,
  ) {
    super(`统计存储锁被占用，等待 ${timeoutMs}ms 超时：${lockFile}`);
    this.name = 'StatsStoreLockTimeoutError';
  }
}

/** 默认休眠实现 */
function defaultSleep(ms: number): Promise<void> {
  return new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * 由目标文件推导锁文件路径
 *
 * @param targetFile 目标文件
 * @returns 锁文件路径
 */
export function lockFileOf(targetFile: string): string {
  return `${targetFile}.lock`;
}

/**
 * 目标文件当前是否被写锁占用
 *
 * @param targetFile 目标文件
 * @returns 是否存在锁文件
 */
export function isStatsStoreLocked(targetFile: string): boolean {
  return existsSync(lockFileOf(targetFile));
}

/** 读取锁内容（损坏/缺失返回 null） */
async function readLockPayload(lockFile: string): Promise<StatsStoreLockPayload | null> {
  try {
    const parsed: unknown = JSON.parse(await fsp.readFile(lockFile, 'utf8'));
    if (!parsed || typeof parsed !== 'object') {
      return null;
    }
    const raw = parsed as Record<string, unknown>;
    if (typeof raw.token !== 'string') {
      return null;
    }
    return {
      pid: typeof raw.pid === 'number' ? raw.pid : -1,
      token: raw.token,
      at: typeof raw.at === 'number' ? raw.at : 0,
    };
  } catch {
    return null;
  }
}

/**
 * 陈旧锁回收：超过阈值才删除，避免误删活跃写者。
 *
 * @param lockFile 锁文件
 * @param staleMs 陈旧阈值
 * @param now 时钟
 * @returns 是否已回收（调用方应立即重试）
 */
async function reclaimIfStale(
  lockFile: string,
  staleMs: number,
  now: () => number,
): Promise<boolean> {
  try {
    const stat = await fsp.stat(lockFile);
    if (now() - stat.mtimeMs < staleMs) {
      return false;
    }
    await fsp.rm(lockFile, { force: true });
    return true;
  } catch (error) {
    // info 锁文件已被释放或不可读：让调用方重试创建
    return (error as NodeJS.ErrnoException).code === 'ENOENT';
  }
}

/** 构造释放句柄（仅释放自己持有的锁） */
function createHandle(lockFile: string, token: string): StatsStoreLockHandle {
  // info 幂等标记：重复释放不产生额外 IO
  let released = false;
  return {
    lockFile,
    async release(): Promise<void> {
      if (released) {
        return;
      }
      released = true;
      const payload = await readLockPayload(lockFile);
      // info 锁已被回收并被他人持有：不删除他人锁
      if (payload && payload.token !== token) {
        return;
      }
      await fsp.rm(lockFile, { force: true });
    },
  };
}

/**
 * 获取统计存储写锁（独占、带超时与陈旧回收）。
 *
 * @param targetFile 目标文件
 * @param options 锁选项
 * @returns 锁句柄
 */
export async function acquireStatsStoreLock(
  targetFile: string,
  options: StatsStoreLockOptions = {},
): Promise<StatsStoreLockHandle> {
  const lockFile = lockFileOf(targetFile);
  const timeoutMs = Math.max(0, options.timeoutMs ?? DEFAULT_STATS_STORE_LOCK_TIMEOUT_MS);
  const staleMs = Math.max(1, options.staleMs ?? DEFAULT_STATS_STORE_LOCK_STALE_MS);
  const pollMs = Math.max(1, options.pollMs ?? DEFAULT_STATS_STORE_LOCK_POLL_MS);
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? defaultSleep;
  const deadline = now() + timeoutMs;
  const token = randomUUID();
  await fsp.mkdir(path.dirname(lockFile), { recursive: true });
  for (;;) {
    try {
      const payload: StatsStoreLockPayload = { pid: process.pid, token, at: now() };
      await fsp.writeFile(lockFile, JSON.stringify(payload), { encoding: 'utf8', flag: 'wx' });
      return createHandle(lockFile, token);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
        throw error;
      }
      if (await reclaimIfStale(lockFile, staleMs, now)) {
        continue;
      }
      const remaining = deadline - now();
      if (remaining <= 0) {
        throw new StatsStoreLockTimeoutError(lockFile, timeoutMs);
      }
      await sleep(Math.min(pollMs, remaining));
    }
  }
}

/**
 * 在写锁内执行任务，无论成功失败都释放锁。
 *
 * @param targetFile 目标文件
 * @param run 任务
 * @param options 锁选项
 * @returns 任务结果
 */
export async function withStatsStoreLock<T>(
  targetFile: string,
  run: (handle: StatsStoreLockHandle) => Promise<T> | T,
  options: StatsStoreLockOptions = {},
): Promise<T> {
  const handle = await acquireStatsStoreLock(targetFile, options);
  try {
    return await run(handle);
  } finally {
    await handle.release();
  }
}

/**
 * 读取已提交文件内容（不获取写锁）。
 *
 * @param file 文件路径
 * @returns 文本；缺失或不可读返回 null
 */
export async function readStatsStoreFileLockFree(file: string): Promise<string | null> {
  try {
    return await fsp.readFile(file, 'utf8');
  } catch {
    return null;
  }
}
