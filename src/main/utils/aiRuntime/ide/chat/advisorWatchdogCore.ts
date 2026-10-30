/**
 * advisorWatchdogCore — advisor 调用看门狗与可中止等待（纯设施，无模块状态）。
 *
 * 给一次 advisor 模型调用加硬超时：到点强制中止任务信号并立即返回，
 * 不等待任务清理，保证不拖轮末收口；任务结果/异常经 outcome 返回，
 * 挂起任务的后续 rejection 被吞掉（避免未处理拒绝）。
 */

/** 看门狗结果：完成 / 失败 / 超时中止 / 外部中止 */
export type AdvisorWatchdogOutcome<T> =
  | { status: 'completed'; value: T }
  | { status: 'failed'; error: unknown }
  | { status: 'timed-out' }
  | { status: 'aborted' };

/** 看门狗选项 */
export interface AdvisorWatchdogOptions {
  /** 超时上限（毫秒） */
  timeoutMs: number;
  /** 外部取消信号（缺省无） */
  signal?: AbortSignal;
}

/**
 * 带看门狗执行任务：到点中止任务信号并立即返回，结果经 outcome 分类返回。
 * 任务抛错归入 failed；外部中止引发的取消归入 aborted。
 * @param task 待执行任务（收到任务侧中止信号）
 * @param options 超时与外部取消配置
 */
export async function runAdvisorWatchdog<T>(
  task: (signal: AbortSignal) => Promise<T>,
  options: AdvisorWatchdogOptions,
): Promise<AdvisorWatchdogOutcome<T>> {
  // 外部已中止：直接返回，不启动任务
  if (options.signal?.aborted) {
    return { status: 'aborted' };
  }
  // 中止控制器：超时或外部中止时触发任务侧信号
  const controller = new AbortController();
  const onExternalAbort = (): void => controller.abort();
  options.signal?.addEventListener('abort', onExternalAbort, { once: true });
  // 启动任务：rejection 落入失败桶（本包装 promise 永不 reject）
  const taskPromise = task(controller.signal).then(
    (value) => ({ ok: true as const, value }),
    (error: unknown) => ({ ok: false as const, error }),
  );
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeoutPromise = new Promise<'timeout'>((resolve) => {
      timer = setTimeout(() => resolve('timeout'), Math.max(0, options.timeoutMs));
    });
    const winner = await Promise.race([timeoutPromise, taskPromise]);
    if (winner === 'timeout') {
      // 强制中止任务信号并立即返回（不等待任务清理）
      controller.abort();
      return { status: 'timed-out' };
    }
    if (winner.ok) {
      return { status: 'completed', value: winner.value };
    }
    // info 外部中止引发的 rejection 归入 aborted，其余归入 failed
    if (options.signal?.aborted) {
      return { status: 'aborted' };
    }
    return { status: 'failed', error: winner.error };
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
    options.signal?.removeEventListener('abort', onExternalAbort);
    // info 吞掉挂起任务后续 rejection（超时路径不等待任务清理）
    void taskPromise.catch(() => undefined);
  }
}

/**
 * 可中止等待：外部取消或等待结束时提前返回。
 * @param ms 等待毫秒数
 * @param signal 外部取消信号（缺省无）
 */
export async function sleepAbortable(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted || ms <= 0) {
    return;
  }
  await new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });
}
