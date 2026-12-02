/**
 * 看门狗采样节流集成测试：降频不写窗口、恢复后重采、过期丢弃与快照统计
 */

import {
  PerfWatchdog,
  type PerfRuntimeSample,
  type PerfTimerHandle,
  type PerfTimerHost,
} from '../perfWatchdogCore';

/** 构造可变时钟 */
function createClock(start = 0): { now: () => number; advance: (ms: number) => void } {
  let current = start;
  return {
    now: () => current,
    advance: (ms: number) => {
      current += ms;
    },
  };
}

/** 构造可控定时器宿主 */
function createTimerHost(): { host: PerfTimerHost; fire: () => void } {
  const handle: PerfTimerHandle = {};
  let captured: (() => void) | null = null;
  return {
    host: {
      setInterval: (handler) => {
        captured = handler;
        return handle;
      },
      clearInterval: () => undefined,
    },
    fire: () => captured?.(),
  };
}

/** 构造看门狗（带采样节流配置） */
function createWatchdog(options: {
  clock: { now: () => number };
  timers: PerfTimerHost;
  sampleRuntime: () => PerfRuntimeSample;
}): PerfWatchdog {
  return new PerfWatchdog({
    now: options.clock.now,
    timers: options.timers,
    sampleRuntime: options.sampleRuntime,
    sampleIntervalMs: 1_000,
    sampling: {
      failureThreshold: 2,
      downgradeFactor: 4,
      downgradeWindowMs: 10_000,
      freshnessMs: 5_000,
    },
  });
}

describe('PerfWatchdog 采样降频与恢复', () => {
  it('连续采样异常进入降频，跳过的 tick 不写窗口，恢复后重新采样', () => {
    const clock = createClock();
    const timers = createTimerHost();
    let calls = 0;
    const sampler = jest.fn((): PerfRuntimeSample => {
      calls += 1;
      if (calls <= 2) {
        throw new Error('sampler boom');
      }
      return { heapUsedBytes: 100, handleCount: 3 };
    });
    const watchdog = createWatchdog({ clock, timers: timers.host, sampleRuntime: sampler });

    watchdog.start();
    clock.advance(1_000);
    timers.fire();
    expect(watchdog.getSampleCount('heap')).toBe(0);
    expect(watchdog.getSamplingStats().state).toBe('downgraded');
    expect(watchdog.getSamplingStats().failures).toBe(2);

    clock.advance(1_000);
    timers.fire();
    expect(sampler).toHaveBeenCalledTimes(2);
    expect(watchdog.getSamplingStats().skipped).toBe(1);
    expect(watchdog.getSampleCount('heap')).toBe(0);

    clock.advance(3_000);
    timers.fire();
    const stats = watchdog.getSamplingStats();
    expect(sampler).toHaveBeenCalledTimes(3);
    expect(watchdog.getSampleCount('heap')).toBe(1);
    expect(watchdog.getSampleCount('handles')).toBe(1);
    expect(stats.state).toBe('normal');
    expect(stats.recoveries).toBe(1);
    expect(stats.effectiveIntervalMs).toBe(4_000);
    expect(stats.degraded).toBe(false);
    watchdog.stop();
  });
});

describe('PerfWatchdog 过期采样丢弃', () => {
  it('迟到的 tick 丢弃采样不写窗口，恢复后重新采样并在快照可见', () => {
    const clock = createClock();
    const timers = createTimerHost();
    const sampler = jest.fn((): PerfRuntimeSample => ({ heapUsedBytes: 100, handleCount: 3 }));
    const watchdog = createWatchdog({ clock, timers: timers.host, sampleRuntime: sampler });

    watchdog.start();
    expect(watchdog.getSampleCount('heap')).toBe(1);

    clock.advance(6_000);
    timers.fire();
    const discarded = watchdog.getSamplingStats();
    expect(sampler).toHaveBeenCalledTimes(1);
    expect(watchdog.getSampleCount('heap')).toBe(1);
    expect(discarded.discarded).toBe(1);
    expect(discarded.lastDiscardedAt).toBe(6_000);
    expect(discarded.degraded).toBe(true);

    clock.advance(1_000);
    timers.fire();
    expect(sampler).toHaveBeenCalledTimes(2);
    expect(watchdog.getSampleCount('heap')).toBe(2);
    expect(watchdog.getSamplingStats().degraded).toBe(false);

    const snapshot = watchdog.snapshot();
    expect(snapshot.sampling).toEqual(watchdog.getSamplingStats());
    expect(snapshot.sampling.sampleIntervalMs).toBe(1_000);
    expect(snapshot.sampling.freshnessMs).toBe(5_000);
    watchdog.stop();
  });
});

describe('PerfWatchdog 采样统计可观测', () => {
  it('resetMetrics 清空采样统计但保留定时器状态', () => {
    const clock = createClock();
    const timers = createTimerHost();
    const sampler = jest.fn((): PerfRuntimeSample => ({ heapUsedBytes: 10, handleCount: 1 }));
    const watchdog = createWatchdog({ clock, timers: timers.host, sampleRuntime: sampler });

    watchdog.start();
    clock.advance(6_000);
    timers.fire();
    expect(watchdog.getSamplingStats().discarded).toBe(1);

    watchdog.resetMetrics();
    const stats = watchdog.getSamplingStats();
    expect(stats.discarded).toBe(0);
    expect(stats.ticks).toBe(0);
    expect(stats.state).toBe('normal');
    expect(watchdog.isRunning()).toBe(true);
    watchdog.stop();
  });
});
