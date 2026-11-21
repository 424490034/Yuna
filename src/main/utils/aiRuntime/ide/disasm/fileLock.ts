import fs from 'node:fs';
import path from 'node:path';

import { DisasmDatabaseError } from './errors';

/** 文件锁句柄 */
export interface FileLockHandle {
  /** 释放锁 */
  release(): void;
}

/** 锁文件内容 */
interface LockRecord {
  pid: number;
  createdAt: number;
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

/** 读取锁记录 */
function readRecord(lockPath: string): LockRecord | undefined {
  try {
    const text = fs.readFileSync(lockPath, 'utf8');
    const parsed = JSON.parse(text) as Partial<LockRecord>;
    if (typeof parsed.pid === 'number' && Number.isFinite(parsed.pid)) {
      return { pid: parsed.pid, createdAt: typeof parsed.createdAt === 'number' ? parsed.createdAt : 0 };
    }
  } catch {
    // 损坏的锁按陈旧锁处理
  }
  return undefined;
}

/** 立即尝试获取文件锁；失败返回 undefined */
export function tryAcquireFileLock(lockTarget: string): FileLockHandle | undefined {
  const lockPath = `${lockTarget}.lock`;
  fs.mkdirSync(path.dirname(lockPath), { recursive: true });
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const fd = fs.openSync(lockPath, 'wx');
      const record: LockRecord = { pid: process.pid, createdAt: Date.now() };
      fs.writeSync(fd, JSON.stringify(record));
      fs.closeSync(fd);
      let released = false;
      return {
        release: () => {
          if (released) {
            return;
          }
          released = true;
          try {
            fs.rmSync(lockPath, { force: true });
          } catch {
            // 释放失败不阻断退出
          }
        },
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
        throw error;
      }
      const record = readRecord(lockPath);
      if (record && isProcessAlive(record.pid)) {
        return undefined;
      }
      try {
        fs.rmSync(lockPath, { force: true });
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

/** 获取文件锁；重试后仍失败抛出占用错误 */
export async function acquireFileLock(
  lockTarget: string,
  options: { retries?: number; retryDelayMs?: number } = {},
): Promise<FileLockHandle> {
  const retries = Math.max(0, options.retries ?? 1);
  const retryDelayMs = Math.max(1, options.retryDelayMs ?? 50);
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    const handle = tryAcquireFileLock(lockTarget);
    if (handle) {
      return handle;
    }
    if (attempt < retries) {
      await new Promise<void>((resolve) => {
        setTimeout(resolve, retryDelayMs);
      });
    }
  }
  throw new DisasmDatabaseError('database-busy', `database ${lockTarget} is in use by another process`);
}
