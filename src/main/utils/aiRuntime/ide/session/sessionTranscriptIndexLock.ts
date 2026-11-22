/**
 * 会话转录索引跨进程锁
 *
 * 口径：以 O_EXCL 独占创建锁文件，记录持有者 pid 与令牌；
 * 持有进程退出后残留锁按 pid 存活探测回收，释放时校验令牌避免误删他人锁。
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { randomUUID } from 'node:crypto';

/** 锁文件记录 */
interface TranscriptIndexLockRecord {
  /** 持有者进程 id */
  pid: number;
  /** 持有者令牌，用于安全释放 */
  token: string;
  /** 获取时间（毫秒） */
  createdAt: number;
}

/** 锁句柄 */
export interface TranscriptIndexLockHandle {
  /** 锁文件路径 */
  readonly path: string;
  /** 释放锁；重复调用安全 */
  release(): void;
}

/** 会话索引锁类别 */
export type TranscriptIndexLockKind = 'sync' | 'recovery';

/** 锁文件后缀 */
const LOCK_SUFFIX: Record<TranscriptIndexLockKind, string> = {
  sync: '.sync.lock',
  recovery: '.recovery.lock',
};

/** 超过该时长的存活 pid 锁按陈旧处理（防 pid 复用） */
const STALE_PID_LOCK_MS = 24 * 60 * 60_000;

/** 推导锁文件路径 */
export function transcriptIndexLockPath(dbPath: string, kind: TranscriptIndexLockKind): string {
  return `${path.resolve(dbPath)}${LOCK_SUFFIX[kind]}`;
}

/** 判断进程是否存活 */
function isProcessAlive(pid: number): boolean {
  if (!Number.isSafeInteger(pid) || pid <= 0) {
    return false;
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/** 读取锁记录 */
function readRecord(lockPath: string): TranscriptIndexLockRecord | undefined {
  try {
    const parsed = JSON.parse(fs.readFileSync(lockPath, 'utf8')) as Partial<TranscriptIndexLockRecord>;
    if (typeof parsed.pid !== 'number' || typeof parsed.token !== 'string') {
      return undefined;
    }
    return {
      pid: parsed.pid,
      token: parsed.token,
      createdAt: typeof parsed.createdAt === 'number' ? parsed.createdAt : 0,
    };
  } catch {
    // 损坏或正在写入的锁按陈旧处理
    return undefined;
  }
}

/** 判断锁是否陈旧：记录损坏、持有进程已退出或存活过久 */
function isStale(record: TranscriptIndexLockRecord | undefined, now: number): boolean {
  if (!record) {
    return true;
  }
  if (!isProcessAlive(record.pid)) {
    return true;
  }
  return now - record.createdAt > STALE_PID_LOCK_MS;
}

/** 回收陈旧锁；内容已变化时不误删 */
function clearStaleLock(lockPath: string): void {
  const record = readRecord(lockPath);
  if (!isStale(record, Date.now())) {
    return;
  }
  try {
    const latest = readRecord(lockPath);
    // 复查仍是同一把锁才回收；已被他人替换时必须放弃
    if (latest && latest.token !== record?.token) {
      return;
    }
    fs.rmSync(lockPath, { force: true });
  } catch {
    // 回收失败留待下次尝试
  }
}

/**
 * 立即尝试获取锁
 *
 * @param dbPath 索引库路径
 * @param kind 锁类别
 * @returns 锁句柄；他人持有时返回 undefined（不等待，避免阻塞主流程）
 */
export function tryAcquireTranscriptIndexLock(
  dbPath: string,
  kind: TranscriptIndexLockKind,
): TranscriptIndexLockHandle | undefined {
  const lockPath = transcriptIndexLockPath(dbPath, kind);
  try {
    fs.mkdirSync(path.dirname(lockPath), { recursive: true });
  } catch {
    return undefined;
  }
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const token = randomUUID();
    try {
      const fd = fs.openSync(lockPath, 'wx');
      const record: TranscriptIndexLockRecord = { pid: process.pid, token, createdAt: Date.now() };
      try {
        fs.writeSync(fd, JSON.stringify(record));
      } finally {
        fs.closeSync(fd);
      }
      let released = false;
      return {
        path: lockPath,
        release: () => {
          if (released) {
            return;
          }
          released = true;
          try {
            // 只删除本持有者写入的锁，避免误删他人重新获取的锁
            if (readRecord(lockPath)?.token === token) {
              fs.rmSync(lockPath, { force: true });
            }
          } catch {
            // 释放失败不阻断同步退出
          }
        },
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
        return undefined;
      }
      clearStaleLock(lockPath);
    }
  }
  return undefined;
}
