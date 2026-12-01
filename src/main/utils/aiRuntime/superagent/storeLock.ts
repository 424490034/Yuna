// info 状态目录独占锁：同一 stateDir 只允许一个写者
// info 进程被强杀会留下陈旧锁，故按持有进程存活性与心跳陈旧两个条件判定后接管

import {
  closeSync,
  existsSync,
  openSync,
  readFileSync,
  statSync,
  unlinkSync,
  utimesSync,
  writeSync,
} from 'node:fs';
import { join } from 'node:path';

/** 锁文件名 */
const LOCK_FILE = 'state.lock';

/** 锁陈旧阈值：心跳超过该时长未更新即视为持有者已失联 */
export const DEFAULT_STALE_MS = 30_000;

/** 状态目录被其他实例占用 */
export class StateDirLockedError extends Error {
  /** 锁文件路径 */
  readonly lockPath: string;
  /** 记录中的持有者进程号（不可解析时为 0） */
  readonly holder: number;

  constructor(lockPath: string, holder: number) {
    super(
      holder > 0
        ? `Super-agent 状态目录已被进程 ${holder} 占用：${lockPath}；请先关闭该进程，或为本次运行换一个状态目录`
        : `Super-agent 状态目录已被占用且持有者进程未知：${lockPath}；请确认没有其他实例在运行后删除该锁文件`,
    );
    this.name = 'StateDirLockedError';
    this.lockPath = lockPath;
    this.holder = holder;
  }
}

/** 打开状态目录锁的选项 */
export interface StateDirLockOptions {
  /** 心跳判定为陈旧的时长（毫秒） */
  stale?: number;
  /** 锁在本进程持有期间丢失时的回调（被其他进程接管、锁文件被删） */
  onCompromised?: (error: Error) => void;
  /** 心跳间隔（毫秒），缺省为陈旧阈值的 1/3 */
  heartbeatMs?: number;
}

/** 锁句柄 */
export interface StateDirLock {
  /** 锁文件路径 */
  readonly lockPath: string;
  /** 释放锁（只删自己持有的锁） */
  release(): void;
  /** 是否已释放 */
  readonly released: boolean;
}

/**
 * 判断锁文件记录的进程是否仍存活。
 * @param pid 进程号
 * @returns 是否存活；进程号不可解析时按「存活」处理（保守，避免误抢占）
 */
function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) {
    return true;
  }
  if (pid === process.pid) {
    return true;
  }
  try {
    // info 信号 0 仅探测存在性，不实际杀进程
    process.kill(pid, 0);
    return true;
  } catch (err) {
    // info EPERM 说明进程存在但无权发信号，仍视为存活
    return (err as { code?: string }).code === 'EPERM';
  }
}

/**
 * 读取锁文件记录的进程号。
 * @param lockPath 锁文件路径
 * @returns 进程号；不可读或不可解析返回 undefined
 */
function readLockPid(lockPath: string): number | undefined {
  try {
    const pid = Number.parseInt(readFileSync(lockPath, 'utf8').trim(), 10);
    return Number.isFinite(pid) ? pid : undefined;
  } catch {
    return undefined;
  }
}

/**
 * 读取锁文件的最后心跳时长。
 * @param lockPath 锁文件路径
 * @returns 自最后修改以来的毫秒数；不可读时为 Infinity（按最陈旧处理）
 */
function lockAgeMs(lockPath: string): number {
  try {
    return Date.now() - statSync(lockPath).mtimeMs;
  } catch {
    return Number.POSITIVE_INFINITY;
  }
}

/**
 * 判断现有锁是否可接管。
 * 持有进程已退出即可接管；持有进程虽显示存活但心跳超过陈旧阈值也接管
 * （进程号可能已被复用，继续等待会永久死锁）。心跳新鲜时一律视为有效占用。
 * @param lockPath 锁文件路径
 * @param stale 陈旧阈值（毫秒）
 * @returns 是否可接管
 */
function canTakeOver(lockPath: string, stale: number): boolean {
  const holder = readLockPid(lockPath);
  if (holder === undefined) {
    return lockAgeMs(lockPath) > stale;
  }
  if (!isProcessAlive(holder)) {
    return true;
  }
  return lockAgeMs(lockPath) > stale;
}

/**
 * 获取状态目录独占锁（存活持有者存在则失败，陈旧锁自动接管）。
 * 取得后按心跳刷新锁文件时间，并在锁丢失时回调 onCompromised。
 * @param dir 状态目录
 * @param options 选项
 * @returns 锁句柄
 */
export function lockStateDir(dir: string, options: StateDirLockOptions = {}): StateDirLock {
  const lockPath = join(dir, LOCK_FILE);
  const stale = options.stale ?? DEFAULT_STALE_MS;
  const heartbeatMs = options.heartbeatMs ?? Math.max(1_000, Math.floor(stale / 3));

  if (existsSync(lockPath)) {
    if (!canTakeOver(lockPath, stale)) {
      throw new StateDirLockedError(lockPath, readLockPid(lockPath) ?? 0);
    }
    // info 持有者已退出或心跳陈旧 → 接管
    try {
      unlinkSync(lockPath);
    } catch {
      // info 竞态下其他进程已清理，继续走创建分支
    }
  }

  // info 写入进程号，便于异常退出后定位占用者
  const fd = openSync(lockPath, 'w');
  writeSync(fd, String(process.pid));
  closeSync(fd);

  let released = false;
  let timer: ReturnType<typeof setInterval> | null = null;

  /** 停止心跳 */
  const stopHeartbeat = (): void => {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  };

  /** 心跳：刷新时间戳并确认锁仍归本进程 */
  const beat = (): void => {
    if (released) {
      return;
    }
    const holder = readLockPid(lockPath);
    if (holder !== process.pid) {
      stopHeartbeat();
      const detail =
        holder === undefined
          ? `状态目录锁已丢失：${lockPath}`
          : `状态目录锁已被进程 ${holder} 接管：${lockPath}`;
      options.onCompromised?.(new Error(`${detail}；为避免双写已停止接管新的工作`));
      return;
    }
    try {
      const now = new Date();
      utimesSync(lockPath, now, now);
    } catch {
      // info 时间戳刷新失败不改变归属判定，下一拍继续校验
    }
  };

  timer = setInterval(beat, heartbeatMs);
  // info 心跳不应阻止进程退出
  (timer as unknown as { unref?: () => void }).unref?.();

  return {
    lockPath,
    get released(): boolean {
      return released;
    },
    release(): void {
      if (released) {
        return;
      }
      released = true;
      stopHeartbeat();
      try {
        // info 只删除自己持有的锁，避免误删已被接管的锁
        if (readLockPid(lockPath) === process.pid) {
          unlinkSync(lockPath);
        }
      } catch {
        // info 文件已不存在时忽略
      }
    },
  };
}

/**
 * 获取状态目录独占锁并返回释放函数。
 * @param dir 状态目录
 * @param options 选项
 * @returns 释放函数
 */
export function acquireStateDirLock(dir: string, options: StateDirLockOptions = {}): () => void {
  const lock = lockStateDir(dir, options);
  return () => lock.release();
}
