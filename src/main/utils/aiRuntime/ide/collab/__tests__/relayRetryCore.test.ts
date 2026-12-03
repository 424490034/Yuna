/**
 * @jest-environment node
 */
// info relayRetryCore 测试：1s→30s 指数退避、±25% 抖动、clear 取消、重复 schedule 不叠加

import { RelayRetry } from '../relayRetryCore';

/** 一条已调度的假定时器 */
interface FakeTimer {
  /** 定时器 id */
  id: number;
  /** 延迟毫秒 */
  delayMs: number;
  /** 到点回调 */
  callback: () => void;
  /** 是否已取消 */
  cleared: boolean;
}

/** 构造可控定时器环境 */
function createTimerHarness(random: () => number): {
  deps: {
    setTimeout: (callback: () => void, delayMs: number) => ReturnType<typeof setTimeout>;
    clearTimeout: (handle: ReturnType<typeof setTimeout>) => void;
    random: () => number;
  };
  timers: FakeTimer[];
  fireAll: () => void;
} {
  const timers: FakeTimer[] = [];
  let nextId = 1;
  const setTimeoutFn = (callback: () => void, delayMs: number): ReturnType<typeof setTimeout> => {
    const id = nextId;
    nextId += 1;
    timers.push({ id, delayMs, callback, cleared: false });
    return id as unknown as ReturnType<typeof setTimeout>;
  };
  const clearTimeoutFn = (handle: ReturnType<typeof setTimeout>): void => {
    const id = handle as unknown as number;
    const timer = timers.find((item) => item.id === id);
    if (timer) {
      timer.cleared = true;
    }
  };
  const fireAll = (): void => {
    for (const timer of timers) {
      if (!timer.cleared) {
        timer.cleared = true;
        timer.callback();
      }
    }
  };
  return { deps: { setTimeout: setTimeoutFn, clearTimeout: clearTimeoutFn, random }, timers, fireAll };
}

describe('RelayRetry', () => {
  it('指数退避 1s→2s→4s，30s 封顶', () => {
    const harness = createTimerHarness(() => 0.5);
    const retry = new RelayRetry(harness.deps);
    retry.schedule(0, () => undefined);
    expect(harness.timers[harness.timers.length - 1].delayMs).toBe(1000);
    retry.schedule(1, () => undefined);
    expect(harness.timers[harness.timers.length - 1].delayMs).toBe(2000);
    retry.schedule(2, () => undefined);
    expect(harness.timers[harness.timers.length - 1].delayMs).toBe(4000);
    retry.schedule(10, () => undefined);
    expect(harness.timers[harness.timers.length - 1].delayMs).toBe(30_000);
  });

  it('抖动在 ±25% 区间', () => {
    const low = createTimerHarness(() => 0);
    const lowRetry = new RelayRetry(low.deps);
    lowRetry.schedule(0, () => undefined);
    expect(low.timers[0].delayMs).toBe(750);

    const high = createTimerHarness(() => 1);
    const highRetry = new RelayRetry(high.deps);
    highRetry.schedule(0, () => undefined);
    expect(high.timers[0].delayMs).toBe(1250);
  });

  it('clear 后 pending=false 且回调不触发', () => {
    const harness = createTimerHarness(() => 0.5);
    const retry = new RelayRetry(harness.deps);
    const calls: number[] = [];
    retry.schedule(0, () => calls.push(1));
    expect(retry.pending).toBe(true);
    retry.clear();
    expect(retry.pending).toBe(false);
    harness.fireAll();
    expect(calls).toEqual([]);
  });

  it('重复 schedule 只保留最后一次', () => {
    const harness = createTimerHarness(() => 0.5);
    const retry = new RelayRetry(harness.deps);
    const calls: string[] = [];
    retry.schedule(0, () => calls.push('first'));
    retry.schedule(1, () => calls.push('second'));
    harness.fireAll();
    expect(calls).toEqual(['second']);
    expect(retry.pending).toBe(false);
  });
});
