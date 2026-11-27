/**
 * 会话归档租约
 *
 * 口径：
 * - 按会话 id 获取独占租约（sidecar 锁 + 进程存活探测），同一会话并发归档只允许一方成功；
 * - 失败方立即返回 null（不阻塞等待），由调用方快速失败；
 * - 进程退出后锁视为陈旧可回收；释放仅删除自身持有的锁，避免误删接管者。
 */

import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** 解析 header 首行中的会话 id（仅取 threadId，不引入会话持久化依赖） */
function parseThreadId(line: string): string | undefined {
  try {
    const raw = JSON.parse(line) as { threadId?: unknown } | null;
    if (raw !== null && typeof raw === 'object' && typeof raw.threadId === 'string') {
      return raw.threadId.length > 0 ? raw.threadId : undefined;
    }
  } catch {
    // info 损坏 header 按无 id 处理
  }
  return undefined;
}

/** 获取租约入参 */
export interface SessionClaimInput {
  /** 会话 id（header threadId） */
  sessionId: string;
  /** 会话文件绝对路径（用于校验 header id 一致） */
  sessionPath: string;
  /** 锁目录覆盖（测试/自定义用） */
  lockDir?: string;
}

/** 租约句柄 */
export interface SessionClaim {
  /** 锁文件路径 */
  lockPath: string;
  /** 释放租约（幂等） */
  release(): void;
}

/** 锁文件记录 */
interface ClaimRecord {
  /** 持有进程 pid */
  pid: number;
  /** 持有令牌（释放时校验） */
  token: string;
  /** 获取时间（毫秒） */
  createdAt: number;
}

/** 租约目录环境变量 */
export const SESSION_OWNERS_DIR_ENV = 'YUNA_SESSION_OWNERS_DIR';

/** 陈旧租约最长保留时间（防 pid 复用或异常残留长期占用） */
const CLAIM_STALE_TTL_MS = 30 * 60 * 1000;

/** 判断锁记录是否仍有效（进程存活且未超时） */
function isActiveClaim(record: ClaimRecord | undefined): record is ClaimRecord {
  if (!record) {
    return false;
  }
  if (Date.now() - record.createdAt > CLAIM_STALE_TTL_MS) {
    return false;
  }
  return isProcessAlive(record.pid);
}

/**
 * 读取会话文件 header 中的会话 id（仅读首行，最多 8KB）。
 * @param file 会话文件
 * @returns 会话 id；缺失或损坏为 undefined
 */
export function readSessionHeaderId(file: string): string | undefined {
  try {
    const fd = fs.openSync(file, 'r');
    try {
      const buffer = Buffer.alloc(8192);
      const { bytesRead } = fs.readSync(fd, buffer, 0, buffer.length, 0);
      const line = buffer.subarray(0, bytesRead).toString('utf8').split('\n')[0] ?? '';
      return parseThreadId(line);
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return undefined;
  }
}

/** 判断进程是否仍存活 */
function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/** 解析租约目录（缺省为用户临时目录下的共享命名空间，不写入会话存储根） */
function resolveOwnersDir(lockDir?: string): string {
  if (lockDir) {
    return lockDir;
  }
  const override = process.env[SESSION_OWNERS_DIR_ENV]?.trim();
  if (override) {
    return override;
  }
  return path.join(os.tmpdir(), 'yuna-session-owners');
}

/** 生成锁文件名（会话 id + 会话文件绝对路径摘要，隔离不同存储根的同名会话） */
function leaseFileName(sessionId: string, sessionPath: string): string {
  const key = `${sessionId}\u0000${path.resolve(sessionPath)}`;
  const digest = createHash('sha256').update(key).digest('hex').slice(0, 32);
  const safeId = /^[A-Za-z0-9_-]{1,64}$/.test(sessionId) ? `${sessionId}-` : '';
  return `${safeId}${digest}.lock`;
}

/** 读取锁记录（损坏按陈旧锁处理） */
function readClaimRecord(lockPath: string): ClaimRecord | undefined {
  try {
    const parsed = JSON.parse(fs.readFileSync(lockPath, 'utf8')) as Partial<ClaimRecord>;
    if (typeof parsed.pid === 'number' && Number.isFinite(parsed.pid)) {
      return {
        pid: parsed.pid,
        token: typeof parsed.token === 'string' ? parsed.token : '',
        createdAt: typeof parsed.createdAt === 'number' ? parsed.createdAt : 0,
      };
    }
  } catch {
    // info 损坏锁按陈旧处理
  }
  return undefined;
}

/** 仅释放自身令牌持有的锁 */
function releaseIfOwned(lockPath: string, token: string): void {
  const record = readClaimRecord(lockPath);
  if (!record || record.token !== token) {
    return;
  }
  try {
    fs.rmSync(lockPath, { force: true });
  } catch {
    // info 释放失败不阻断后续流程
  }
}

/**
 * 尝试获取会话归档租约。
 * @param input 租约入参
 * @returns 租约句柄；已被占用或校验失败返回 null
 */
export function tryClaimSession(input: SessionClaimInput): SessionClaim | null {
  // info header id 与请求不一致说明不是同一会话，拒绝以免归档错误文件
  const onDiskId = readSessionHeaderId(input.sessionPath);
  if (onDiskId !== undefined && onDiskId !== input.sessionId) {
    return null;
  }
  const dir = resolveOwnersDir(input.lockDir);
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch {
    return null;
  }
  const lockPath = path.join(dir, leaseFileName(input.sessionId, input.sessionPath));
  // info 首次尝试失败时若为陈旧锁，回收后重试一次即止（失败方快速返回）
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const token = randomUUID();
    try {
      const fd = fs.openSync(lockPath, 'wx');
      try {
        const record: ClaimRecord = { pid: process.pid, token, createdAt: Date.now() };
        fs.writeSync(fd, JSON.stringify(record));
      } finally {
        fs.closeSync(fd);
      }
      let released = false;
      return {
        lockPath,
        release: () => {
          if (released) {
            return;
          }
          released = true;
          releaseIfOwned(lockPath, token);
        },
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
        return null;
      }
      const record = readClaimRecord(lockPath);
      if (isActiveClaim(record)) {
        return null;
      }
      try {
        fs.rmSync(lockPath, { force: true });
      } catch {
        return null;
      }
    }
  }
  return null;
}

/**
 * 查询会话是否已被占用（只探测，不获取）。
 * @param input 探测入参
 * @returns 是否被占用
 */
export function isSessionClaimed(input: SessionClaimInput): boolean {
  const dir = resolveOwnersDir(input.lockDir);
  const lockPath = path.join(dir, leaseFileName(input.sessionId, input.sessionPath));
  return isActiveClaim(readClaimRecord(lockPath));
}
