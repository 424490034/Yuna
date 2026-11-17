/**
 * decisionOutboxLock — 决策 outbox 跨进程文件锁
 *
 * 口径：`open(lock, 'wx')` 原子抢占；持有者崩溃遗留的过期锁按 mtime 回收；
 * 等待有上限（默认 2s），拿不到锁返回 locked=false，由调用方降级为下轮重试。
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import {
  DECISION_OUTBOX_LOCK_NAME,
  DECISION_OUTBOX_LOCK_STALE_MS,
} from './decisionOutboxCore';

/** 加锁结果 */
export type DecisionOutboxLockResult<T> =
  | { locked: true; value: T }
  | { locked: false };

/** 判断是否为文件已存在错误 */
function isExistsError(error: unknown): boolean {
  return (error as NodeJS.ErrnoException | undefined)?.code === 'EEXIST';
}

/** 短暂等待 */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * 在 outbox 根目录上执行加锁动作。
 *
 * @param root 队列根目录
 * @param action 加锁后要执行的动作
 * @param options 等待上限 / 过期阈值 / 时钟
 * @returns 加锁结果；拿不到锁时 locked=false
 */
export async function withDecisionOutboxLock<T>(
  root: string,
  action: () => Promise<T>,
  options?: { waitMs?: number; staleMs?: number; now?: () => number },
): Promise<DecisionOutboxLockResult<T>> {
  await fs.mkdir(root, { recursive: true });
  const now = options?.now ?? Date.now;
  const staleMs = options?.staleMs ?? DECISION_OUTBOX_LOCK_STALE_MS;
  const deadline = now() + (options?.waitMs ?? 2_000);
  const lockFile = path.join(root, DECISION_OUTBOX_LOCK_NAME);
  let handle: fs.FileHandle | undefined;
  while (!handle) {
    try {
      handle = await fs.open(lockFile, 'wx');
    } catch (error) {
      if (!isExistsError(error)) {
        throw error;
      }
      // info 崩溃遗留锁：超过过期阈值直接回收，否则等待持有者释放
      try {
        const stat = await fs.stat(lockFile);
        if (now() - stat.mtimeMs > staleMs) {
          await fs.rm(lockFile, { force: true });
          continue;
        }
      } catch {
        continue;
      }
      if (now() >= deadline) {
        return { locked: false };
      }
      await sleep(20);
    }
  }
  try {
    await handle.writeFile(JSON.stringify({ pid: process.pid, at: now() }), 'utf-8');
    const value = await action();
    return { locked: true, value };
  } finally {
    await handle.close().catch(() => undefined);
    await fs.rm(lockFile, { force: true }).catch(() => undefined);
  }
}
