/**
 * 原生压缩取消语义
 *
 * 口径：用户中止与普通失败分离，调用方按 aborted 收尾而不是 failed。
 */

/** 原生压缩取消错误 */
export class CompactionAbortError extends Error {
  constructor() {
    super('原生压缩已取消');
    this.name = 'CompactionAbortError';
  }
}

/**
 * 判定是否为压缩取消错误
 *
 * @param error 任意错误
 * @returns 是否取消
 */
export function isCompactionAbort(error: unknown): boolean {
  return (
    error instanceof CompactionAbortError ||
    (error instanceof Error && error.name === 'CompactionAbortError')
  );
}

/**
 * 折叠每窗口前的取消守卫：已取消则抛出压缩取消错误
 *
 * @param signal 调用方取消信号（可选）
 */
export function throwIfCompactionAborted(signal?: AbortSignal): void {
  if (!signal?.aborted) {
    return;
  }
  // info 已携带专用取消错误时原样抛出，否则归一为压缩取消错误
  if (signal.reason instanceof CompactionAbortError) {
    throw signal.reason;
  }
  throw new CompactionAbortError();
}
