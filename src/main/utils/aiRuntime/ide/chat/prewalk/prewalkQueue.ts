/**
 * prewalk 单任务排队器
 *
 * 同线程任务串行执行（单任务互斥）：新任务排在链尾之后，前序任务
 * 成功或失败均不阻断后续任务；线程空闲后自清理防映射无界增长。
 */

/** 线程 → 当前链尾（已消化异常，恒 resolve） */
const threadTails = new Map<string, Promise<void>>();

/**
 * 将任务排入同线程串行链（单任务互斥 + 排队）
 *
 * @param threadId 线程 id
 * @param task 异步任务（内部异常由调用方自理；本函数保证链不被 reject 打断）
 * @returns 本任务完成信号
 */
export async function enqueueThreadPrewalk(
  threadId: string,
  task: () => Promise<void>,
): Promise<void> {
  const previous = threadTails.get(threadId) ?? Promise.resolve();
  // info 链式串行：无论前序成败都接续执行本任务
  const current = previous
    .then(task, task)
    .then(
      () => undefined,
      () => undefined,
    );
  threadTails.set(threadId, current);
  await current;
  // info 链尾自清理：仍指向自身时移除（新任务已接管则保留）
  if (threadTails.get(threadId) === current) {
    threadTails.delete(threadId);
  }
}
