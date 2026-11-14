/**
 * 截断错误信息
 * @param error 错误
 * @returns 错误文本
 */
export const toErrorMessage = (error: unknown): string => {
  const message = error instanceof Error ? error.message : String(error);
  return message.slice(0, 2000);
};

/**
 * 以超时限制执行钩子
 * @param run 执行函数
 * @param timeoutMs 超时时间
 * @returns 执行结果
 */
export const runWithTimeout = async <T>(
  run: () => T | Promise<T>,
  timeoutMs: number,
): Promise<T> => {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      Promise.resolve().then(run),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error('插件钩子执行超时'));
        }, timeoutMs);
        timer.unref?.();
      }),
    ]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
};
