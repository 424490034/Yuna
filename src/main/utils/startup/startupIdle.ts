/**
 * 启动空闲闸门：延后任务在窗口可见后继续等待一个空闲窗口再执行。
 *
 * 主进程没有 requestIdleCallback，这里用短定时器把延后工作推到首帧之后的
 * 事件循环空档，避免与首帧渲染、首轮输入直接竞争；取消时立即放行交给编排器跳过。
 */

/** 默认空闲延迟：足够越过首帧渲染与首轮输入派发 */
export const STARTUP_IDLE_DELAY_MS = 400;

/**
 * 等待启动空闲窗口。
 * 已取消时立即放行；否则等待指定延迟后放行，期间取消会提前结束并清理定时器。
 */
export function waitForStartupIdle(
  signal?: AbortSignal,
  delayMs = STARTUP_IDLE_DELAY_MS,
): Promise<void> {
  if (signal?.aborted) {
    return Promise.resolve();
  }
  return new Promise<void>((resolve) => {
    /** 是否已收尾 */
    let settled = false;

    /** 收尾：清理定时器与监听后放行 */
    const finish = (): void => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', finish);
      resolve();
    };

    const timer = setTimeout(finish, Math.max(0, delayMs));
    signal?.addEventListener('abort', finish, { once: true });
  });
}

/**
 * 组合闸门：先等待窗口可见，再等待空闲窗口。
 * 用于启动编排器的 deferredStartGate，保证延后任务不早于首帧。
 */
export function createStartupIdleGate(
  visibleGate: Promise<void>,
  delayMs = STARTUP_IDLE_DELAY_MS,
  signal?: AbortSignal,
): Promise<void> {
  return visibleGate.then(() => waitForStartupIdle(signal, delayMs));
}
