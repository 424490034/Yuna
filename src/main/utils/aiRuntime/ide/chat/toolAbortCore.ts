/**
 * toolAbortCore — 工具执行取消信号读取与可取消等待辅助。
 *
 * 只处理调用方传入的 AbortSignal，不创建外部可见状态。
 */

/**
 * 从 AI SDK 工具执行的第二入参读取取消信号。
 * @param options 工具 execute 的第二个参数（可能是对象）
 * @returns 合法的 AbortSignal；否则 undefined
 */
export function readExecuteAbortSignal(options: unknown): AbortSignal | undefined {
  if (options === null || typeof options !== 'object') return undefined;
  const signal = (options as { abortSignal?: unknown }).abortSignal;
  if (
    signal !== null &&
    typeof signal === 'object' &&
    typeof (signal as AbortSignal).aborted === 'boolean' &&
    typeof (signal as AbortSignal).addEventListener === 'function' &&
    typeof (signal as AbortSignal).removeEventListener === 'function'
  ) {
    return signal as AbortSignal;
  }
  return undefined;
}

/**
 * 将取消信号转换为调度层抛出的错误；已有错误原因优先保留。
 * @param signal 已取消的信号
 * @returns 供 Promise 拒绝的错误值
 */
export function toolAbortReason(signal: AbortSignal): unknown {
  const reason: unknown = signal.reason;
  if (reason instanceof Error) return reason;
  const error = new Error('The operation was aborted');
  error.name = 'AbortError';
  return error;
}

/**
 * 等待 Promise，同时响应取消信号；取消时立即拒绝，不等待原 Promise 完成。
 * 原 Promise 后续结算不会影响调用方，取消后会移除监听，避免泄漏。
 * @param promise 待等待任务
 * @param signal 可选取消信号
 * @returns 原任务结果或取消错误
 */
export function waitUnlessAborted<T>(
  promise: Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  if (signal === undefined) return promise;
  if (signal.aborted) return Promise.reject(toolAbortReason(signal));
  return new Promise<T>((resolve, reject) => {
    /** 取消监听器：立即拒绝等待并阻止原任务后续影响结果 */
    const onAbort = (): void => {
      reject(toolAbortReason(signal));
    };
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener('abort', onAbort);
        reject(error);
      },
    );
  });
}
