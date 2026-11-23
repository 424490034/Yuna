/** 有界并发执行：按输入顺序返回结果，失败向上抛出。 */

/** 并发执行选项。 */
export interface RunWithConcurrencyOptions {
  /** 同时在途任务上限（至少 1）。 */
  limit: number;
}

/**
 * 以固定并发度执行任务，结果顺序与输入一致。
 * @param items 输入项
 * @param options 并发选项
 * @param worker 单项执行器
 * @returns 与输入同序的结果
 */
export async function runWithConcurrency<T, R>(
  items: readonly T[],
  options: RunWithConcurrencyOptions,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const limit = Math.max(1, Math.floor(options.limit));
  const results = new Array<R>(items.length);
  let next = 0;
  const runNext = async (): Promise<void> => {
    for (;;) {
      const index = next;
      next += 1;
      if (index >= items.length) {
        return;
      }
      results[index] = await worker(items[index] as T, index);
    }
  };
  const lanes = Array.from({ length: Math.min(limit, items.length) }, () => runNext());
  await Promise.all(lanes);
  return results;
}
