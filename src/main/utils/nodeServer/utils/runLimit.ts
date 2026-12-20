// 有界并发池：最多 limit 个 worker 并行，全部完成后 resolve；单项失败不影响其他任务

import { Deque } from '@deepseek-ai/dsh-deque';

export async function runLimit<T>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<void>,
): Promise<void> {
  const queue = new Deque<T>();
  for (const item of items) {
    queue.pushBack(item);
  }
  const safeLimit = Math.max(1, Math.min(limit, queue.size));
  let index = 0;
  const next = async (): Promise<void> => {
    while (queue.size > 0) {
      const item = queue.popFront() as T;
      const current = index++;
      try {
        await worker(item, current);
      } catch {
        /* 单项失败仅跳过，继续处理剩余任务 */
      }
    }
  };
  await Promise.all(Array.from({ length: safeLimit }, () => next()));
}