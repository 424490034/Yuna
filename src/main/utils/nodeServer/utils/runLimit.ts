// 有界并发池：最多 limit 个 worker 并行，全部完成后 resolve；单项失败不影响其他任务
export async function runLimit<T>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<void>,
): Promise<void> {
  const queue = [...items];
  const safeLimit = Math.max(1, Math.min(limit, queue.length));
  let index = 0;
  const next = async (): Promise<void> => {
    while (queue.length > 0) {
      const item = queue.shift() as T;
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