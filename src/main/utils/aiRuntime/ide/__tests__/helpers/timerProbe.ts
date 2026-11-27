/**
 * 计时器泄漏探针：同时包裹全局与 node:timers，断言 soak 结束后 parent 侧计时器收敛。
 */

import * as nodeTimers from 'node:timers';

/** 计时器键：Node 返回对象，浏览器返回数字 */
type TimerKey = number | object;

/** 计时器注册签名 */
type SetTimerFn = (
  callback: (...args: unknown[]) => void,
  ms?: number,
  ...args: unknown[]
) => ReturnType<typeof setTimeout>;

/** 计时器清理签名 */
type ClearTimerFn = (handle: ReturnType<typeof setTimeout>) => void;

/** 可变定时器模块视图（测试内包裹） */
interface MutableTimersModule {
  setInterval: typeof nodeTimers.setInterval;
  clearInterval: typeof nodeTimers.clearInterval;
}

/** 计时器泄漏探针 */
export interface TimerLeakProbe {
  /** 当前仍挂起的计时器数量 */
  active(): number;
  /** 明细文本 */
  detail(): string;
  /** 还原全局与 node:timers 实现 */
  restore(): void;
}

/**
 * 统计计时器归属副本：全局 setTimeout/setInterval 与 node:timers.setInterval 都要覆盖。
 * 定时器触发或清理时从集合移除；只观察本进程 parent 侧。
 */
export function createTimerLeakProbe(): TimerLeakProbe {
  const timeouts = new Set<TimerKey>();
  const intervals = new Set<TimerKey>();

  const originalSetTimeout = globalThis.setTimeout as unknown as SetTimerFn;
  const originalClearTimeout = globalThis.clearTimeout as unknown as ClearTimerFn;
  const originalSetInterval = globalThis.setInterval as unknown as SetTimerFn;
  const originalClearInterval = globalThis.clearInterval as unknown as ClearTimerFn;
  const mutableTimers = nodeTimers as unknown as MutableTimersModule;
  const originalNodeSetInterval = mutableTimers.setInterval;
  const originalNodeClearInterval = mutableTimers.clearInterval;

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

  /** 包裹 node:timers.setInterval，登记由 daemon 直接导入的间隔定时器 */
  const wrappedNodeSetInterval: typeof nodeTimers.setInterval = (callback, ms, ...args) => {
    const handle = originalNodeSetInterval(callback, ms, ...args);
    intervals.add(handle as TimerKey);
    return handle;
  };
  /** 包裹 node:timers.clearInterval，保持与全局清理计数一致 */
  const wrappedNodeClearInterval: typeof nodeTimers.clearInterval = (handle) => {
    intervals.delete(handle as unknown as TimerKey);
    originalNodeClearInterval(handle);
  };

  globalThis.setTimeout = wrappedSetTimeout as unknown as typeof globalThis.setTimeout;
  globalThis.clearTimeout = wrappedClearTimeout as unknown as typeof globalThis.clearTimeout;
  globalThis.setInterval = wrappedSetInterval as unknown as typeof globalThis.setInterval;
  globalThis.clearInterval = wrappedClearInterval as unknown as typeof globalThis.clearInterval;
  mutableTimers.setInterval = wrappedNodeSetInterval;
  mutableTimers.clearInterval = wrappedNodeClearInterval;

  return {
    active: () => timeouts.size + intervals.size,
    detail: () => `timeouts=${timeouts.size} intervals=${intervals.size}`,
    restore: () => {
      globalThis.setTimeout = originalSetTimeout as unknown as typeof globalThis.setTimeout;
      globalThis.clearTimeout = originalClearTimeout as unknown as typeof globalThis.clearTimeout;
      globalThis.setInterval = originalSetInterval as unknown as typeof globalThis.setInterval;
      globalThis.clearInterval = originalClearInterval as unknown as typeof globalThis.clearInterval;
      mutableTimers.setInterval = originalNodeSetInterval;
      mutableTimers.clearInterval = originalNodeClearInterval;
    },
  };
}
