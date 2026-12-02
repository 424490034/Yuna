/**
 * 定时器泄漏探针：统计全局 setTimeout/setInterval，供 soak 用例在 parent 侧检查计时器收敛。
 */

/** 定时器句柄（Node 句柄对象或浏览器数字） */
type TimerKey = number | object;

/** 定时器注入签名 */
type SetTimerFn = (
  callback: (...args: unknown[]) => void,
  ms?: number,
  ...args: unknown[]
) => ReturnType<typeof setTimeout>;

/** 定时器清理签名 */
type ClearTimerFn = (handle: ReturnType<typeof setTimeout>) => void;

/** 计时器泄漏探针 */
export interface TimerLeakProbe {
  /** 当前未清理的计时器数量 */
  active(): number;
  /** 明细文本 */
  detail(): string;
  /** 还原全局计时器实现 */
  restore(): void;
}

/**
 * 统计计时器数量：包装全局 setTimeout/setInterval。
 * 计时器在触发或显式清理后移除，只观察本进程 parent 侧。
 */
export function createTimerLeakProbe(): TimerLeakProbe {
  const timeouts = new Set<TimerKey>();
  const intervals = new Set<TimerKey>();

  const originalSetTimeout = globalThis.setTimeout as unknown as SetTimerFn;
  const originalClearTimeout = globalThis.clearTimeout as unknown as ClearTimerFn;
  const originalSetInterval = globalThis.setInterval as unknown as SetTimerFn;
  const originalClearInterval = globalThis.clearInterval as unknown as ClearTimerFn;

  const wrappedSetTimeout: SetTimerFn = (callback, ms, ...args) => {
    let handle: ReturnType<typeof setTimeout> | null = null;
    handle = originalSetTimeout(() => {
      if (handle !== null) {
        timeouts.delete(handle as TimerKey);
      }
      callback(...args);
    }, ms);
    timeouts.add(handle as TimerKey);
    return handle as ReturnType<typeof setTimeout>;
  };
  const wrappedClearTimeout: ClearTimerFn = (handle) => {
    timeouts.delete(handle as TimerKey);
    originalClearTimeout(handle);
  };
  const wrappedSetInterval: SetTimerFn = (callback, ms, ...args) => {
    const handle = originalSetInterval(callback, ms, ...args);
    intervals.add(handle as TimerKey);
    return handle;
  };
  const wrappedClearInterval: ClearTimerFn = (handle) => {
    intervals.delete(handle as TimerKey);
    originalClearInterval(handle);
  };

  globalThis.setTimeout = wrappedSetTimeout as unknown as typeof globalThis.setTimeout;
  globalThis.clearTimeout = wrappedClearTimeout as unknown as typeof globalThis.clearTimeout;
  globalThis.setInterval = wrappedSetInterval as unknown as typeof globalThis.setInterval;
  globalThis.clearInterval = wrappedClearInterval as unknown as typeof globalThis.clearInterval;

  return {
    active: () => timeouts.size + intervals.size,
    detail: () => `timeouts=${timeouts.size} intervals=${intervals.size}`,
    restore: () => {
      globalThis.setTimeout = originalSetTimeout as unknown as typeof globalThis.setTimeout;
      globalThis.clearTimeout = originalClearTimeout as unknown as typeof globalThis.clearTimeout;
      globalThis.setInterval = originalSetInterval as unknown as typeof globalThis.setInterval;
      globalThis.clearInterval = originalClearInterval as unknown as typeof globalThis.clearInterval;
    },
  };
}
