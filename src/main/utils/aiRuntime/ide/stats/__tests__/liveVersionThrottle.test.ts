/**
 * @jest-environment node
 */
// info liveVersionThrottle 测试：首请求立即生效、同步期降频、max-wait 封顶、dispose 清理

import { LiveVersionThrottle, type LiveVersionDeps } from '../liveVersionThrottle';

/** 一条假定时器 */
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

/** 构造可控时间/调度环境 */
function createHarness(start = 1_000_000): {
  deps: LiveVersionDeps;
  timers: FakeTimer[];
  advance: (ms: number) => void;
} {
  const timers: FakeTimer[] = [];
  let now = start;
  let nextId = 1;
  const deps: LiveVersionDeps = {
    now: () => now,
    schedule: (callback, delayMs) => {
      const id = nextId;
      nextId += 1;
      timers.push({ id, delayMs, callback, cleared: false });
      return () => {
        const timer = timers.find((item) => item.id === id);
        if (timer) {
          timer.cleared = true;
        }
      };
    },
  };
  return {
    deps,
    timers,
    advance: (ms) => {
      now += ms;
      for (const timer of timers) {
        if (!timer.cleared && timer.delayMs <= ms) {
          timer.cleared = true;
          timer.callback();
        }
      }
    },
  };
}

describe('LiveVersionThrottle', () => {
  it('首次请求立即递增', () => {
    const harness = createHarness();
    const throttle = new LiveVersionThrottle({ deps: harness.deps });
    const versions: number[] = [];
    throttle.subscribe((version) => versions.push(version));
    throttle.request();
    expect(throttle.version()).toBe(2);
    expect(versions).toEqual([2]);
  });

  it('同步期降频到 15s，退出同步后回落到 1s', () => {
    const harness = createHarness();
    const throttle = new LiveVersionThrottle({
      deps: harness.deps,
      maxWaitMs: 0,
      throttleMs: 1000,
      syncingThrottleMs: 15_000,
    });
    throttle.request();
    throttle.setSyncing(true);
    throttle.request();
    expect(harness.timers[harness.timers.length - 1].delayMs).toBe(15_000);
    throttle.setSyncing(false);
    expect(harness.timers[harness.timers.length - 1].delayMs).toBe(1000);
  });

  it('max-wait 封顶，避免同步期长节流饿死', () => {
    const harness = createHarness();
    const throttle = new LiveVersionThrottle({
      deps: harness.deps,
      maxWaitMs: 5000,
      throttleMs: 1000,
      syncingThrottleMs: 15_000,
    });
    throttle.request();
    throttle.setSyncing(true);
    throttle.request();
    expect(harness.timers[harness.timers.length - 1].delayMs).toBe(5000);
    harness.advance(5000);
    expect(throttle.version()).toBe(3);
  });

  it('dispose 后挂起递增不再触发', () => {
    const harness = createHarness();
    const throttle = new LiveVersionThrottle({ deps: harness.deps });
    throttle.request();
    throttle.request();
    throttle.dispose();
    harness.advance(10_000);
    expect(throttle.version()).toBe(2);
  });
});
