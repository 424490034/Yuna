/**
 * 性能看门狗测试：P95 阈值判定、冷却去重、注入时钟、注入时钟器与 unref
 */

import {
  DEFAULT_PERF_THRESHOLDS,
  PERF_METRIC_NAMES,
  PerfWatchdog,
  type PerfAlert,
  type PerfMetricName,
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
function createTimerHost(): {
  host: PerfTimerHost;
  handle: PerfTimerHandle & { unref: jest.Mock };
  setIntervalMock: jest.Mock;
  clearIntervalMock: jest.Mock;
  fire: () => void;
} {
  const handle = { unref: jest.fn() };
  let captured: (() => void) | null = null;
  const setIntervalMock = jest.fn((handler: () => void) => {
    captured = handler;
    return handle;
  });
  const clearIntervalMock = jest.fn();
  return {
    host: { setInterval: setIntervalMock, clearInterval: clearIntervalMock },
    handle,
    setIntervalMock,
    clearIntervalMock,
    fire: () => captured?.(),
  };
}

describe('PerfWatchdog 阈值判定', () => {
  it('P95 超阈值触发一次结构化告警', () => {
    const clock = createClock();
    const alerts: PerfAlert[] = [];
    const watchdog = new PerfWatchdog({
      now: clock.now,
      thresholds: { rpc: { limit: 120, mode: 'p95' } },
      onAlert: (alert) => alerts.push(alert),
    });
    for (let index = 0; index < 8; index += 1) {
      watchdog.record('rpc', 50);
    }
    const evaluation = watchdog.record('rpc', 200);
    expect(evaluation.p95).toBe(200);
    expect(evaluation.sampleCount).toBe(9);
    expect(evaluation.exceeded).toBe(true);
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({
      metric: 'rpc',
      mode: 'p95',
      severity: 'warn',
      value: 200,
      threshold: 120,
      suppressed: 0,
    });
  });

  it('P95 未超阈值与等于阈值均不告警', () => {
    const clock = createClock();
    const alerts: PerfAlert[] = [];
    const watchdog = new PerfWatchdog({
      now: clock.now,
      thresholds: { rpc: { limit: 120, mode: 'p95' } },
      onAlert: (alert) => alerts.push(alert),
    });
    for (let index = 0; index < 20; index += 1) {
      watchdog.record('rpc', index < 18 ? 50 : 120);
    }
    expect(watchdog.evaluate('rpc').p95).toBe(120);
    expect(alerts).toHaveLength(0);
  });

  it('冷却期内抑制告警并在冷却结束后带抑制计数重发', () => {
    const clock = createClock();
    const alerts: PerfAlert[] = [];
    const watchdog = new PerfWatchdog({
      now: clock.now,
      cooldownMs: 1_000,
      thresholds: { heap: { limit: 100, mode: 'latest' } },
      onAlert: (alert) => alerts.push(alert),
    });
    watchdog.record('heap', 150);
    clock.advance(200);
    watchdog.record('heap', 150);
    clock.advance(200);
    watchdog.record('heap', 150);
    expect(alerts).toHaveLength(1);
    expect(alerts[0].suppressed).toBe(0);

    clock.advance(1_000);
    watchdog.record('heap', 150);
    expect(alerts).toHaveLength(2);
    expect(alerts[1].suppressed).toBe(2);
    // info 冷却抑制明细保留时间 / 对象 / 实测值 / 阈值，供复盘
    const suppressionSnapshot = watchdog.snapshot();
    expect(suppressionSnapshot.recentSuppressions).toHaveLength(2);
    expect(suppressionSnapshot.recentSuppressions[0]).toMatchObject({
      at: 200,
      metric: 'heap',
      mode: 'latest',
      value: 150,
      threshold: 100,
    });
    expect(suppressionSnapshot.recentSuppressions[1]).toMatchObject({ at: 400 });
  });

  it('取消订阅后不再收到告警', () => {
    const clock = createClock();
    const alerts: PerfAlert[] = [];
    const watchdog = new PerfWatchdog({
      now: clock.now,
      thresholds: { handles: { limit: 2, mode: 'latest' } },
    });
    const unsubscribe = watchdog.onAlert((alert) => alerts.push(alert));
    watchdog.record('handles', 10);
    unsubscribe();
    watchdog.record('handles', 10);
    expect(alerts).toHaveLength(1);
  });

  it('样本不足最小样本数时不告警', () => {
    const clock = createClock();
    const alerts: PerfAlert[] = [];
    const watchdog = new PerfWatchdog({
      now: clock.now,
      thresholds: { lsp: { limit: 100, mode: 'p95', minSamples: 3 } },
      onAlert: (alert) => alerts.push(alert),
    });
    watchdog.record('lsp', 500);
    watchdog.record('lsp', 500);
    expect(alerts).toHaveLength(0);
    watchdog.record('lsp', 500);
    expect(alerts).toHaveLength(1);
  });

  it('非法样本被忽略且不改变窗口', () => {
    const watchdog = new PerfWatchdog();
    watchdog.record('index', Number.NaN);
    watchdog.record('index', -5);
    expect(watchdog.getSampleCount('index')).toBe(0);
  });
});

describe('PerfWatchdog 运行时采样与定时器', () => {
  it('启动时立即采样并安装 unref 定时器，停止时清理', () => {
    const clock = createClock();
    const timers = createTimerHost();
    const sampler = jest.fn(() => ({ heapUsedBytes: 2_000, handleCount: 10 }));
    const watchdog = new PerfWatchdog({
      now: clock.now,
      timers: timers.host,
      sampleRuntime: sampler,
      sampleIntervalMs: 15_000,
      thresholds: {
        heap: { limit: 1_000, mode: 'latest' },
        handles: { limit: 5, mode: 'latest' },
      },
    });

    expect(watchdog.start()).toBe(true);
    expect(sampler).toHaveBeenCalledTimes(1);
    expect(timers.setIntervalMock).toHaveBeenCalledWith(expect.any(Function), 15_000);
    expect(timers.handle.unref).toHaveBeenCalledTimes(1);
    expect(watchdog.getSampleCount('heap')).toBe(1);
    expect(watchdog.getSampleCount('handles')).toBe(1);

    timers.fire();
    expect(sampler).toHaveBeenCalledTimes(2);

    expect(watchdog.start()).toBe(false);
    expect(timers.setIntervalMock).toHaveBeenCalledTimes(1);
    expect(watchdog.stop()).toBe(true);
    expect(timers.clearIntervalMock).toHaveBeenCalledWith(timers.handle);
    expect(watchdog.stop()).toBe(false);
  });

  it('采样异常不影响定时器继续运行', () => {
    const timers = createTimerHost();
    const sampler = jest
      .fn<PerfRuntimeSample, []>()
      .mockImplementationOnce(() => {
        throw new Error('sampler boom');
      })
      .mockImplementation(() => ({ heapUsedBytes: 10, handleCount: 2 }));
    const watchdog = new PerfWatchdog({
      timers: timers.host,
      sampleRuntime: sampler,
      sampleIntervalMs: 1_000,
    });
    expect(() => watchdog.start()).not.toThrow();
    expect(() => timers.fire()).not.toThrow();
    expect(sampler).toHaveBeenCalledTimes(2);
    watchdog.stop();
  });

  it('快照覆盖全部指标并带阈值信息', () => {
    const watchdog = new PerfWatchdog();
    const snapshot = watchdog.snapshot();
    expect(Object.keys(snapshot.metrics).sort()).toEqual([...PERF_METRIC_NAMES].sort());
    expect(snapshot.metrics.rpc.limit).toBe(DEFAULT_PERF_THRESHOLDS.rpc.limit);
    expect(snapshot.metrics.heap.mode).toBe('latest');
  });

  it('P95 指标样本不足观察门槛时为 sampleSufficient=false，达到 20 个后为 true', () => {
    const watchdog = new PerfWatchdog();
    for (let index = 0; index < 19; index += 1) {
      watchdog.record('rpc', 10);
    }
    expect(watchdog.snapshot().metrics.rpc.sampleSufficient).toBe(false);
    watchdog.record('rpc', 10);
    expect(watchdog.snapshot().metrics.rpc.sampleSufficient).toBe(true);
  });

  it('latest 指标按 minSamples 判定，首个样本即可判定', () => {
    const watchdog = new PerfWatchdog();
    watchdog.record('heap', 1);
    expect(watchdog.snapshot().metrics.heap.sampleSufficient).toBe(true);
  });

  it('维度快照同样带 sampleSufficient 字段', () => {
    const watchdog = new PerfWatchdog();
    watchdog.record('rpc', 10, { routeGroup: 'computer', ioClass: 'normal', stream: false });
    const dimensions = watchdog.snapshot().dimensions;
    const key = Object.keys(dimensions)[0];
    expect(key).toBeDefined();
    expect(dimensions[key].sampleSufficient).toBe(false);
  });

  it('快照带窗口容量、最后样本时间与慢样本数', () => {
    const clock = createClock(1000);
    const watchdog = new PerfWatchdog({
      now: clock.now,
      thresholds: { rpc: { limit: 100, mode: 'p95' } },
    });
    watchdog.record('rpc', 50);
    clock.advance(500);
    watchdog.record('rpc', 200);
    watchdog.record('rpc', 150, {
      routeGroup: 'computer',
      ioClass: 'normal',
      stream: false,
    });
    const snapshot = watchdog.snapshot();
    expect(snapshot.windowCapacity).toBeGreaterThan(0);
    expect(snapshot.metrics.rpc.windowCapacity).toBe(snapshot.windowCapacity);
    expect(snapshot.metrics.rpc.lastSampleAt).toBe(1500);
    expect(snapshot.metrics.rpc.slowSampleCount).toBe(2);
    const dimension = Object.values(snapshot.dimensions)[0];
    expect(dimension).toBeDefined();
    expect(dimension.windowCapacity).toBeGreaterThan(0);
    expect(dimension.lastSampleAt).toBe(1500);
    expect(dimension.slowSampleCount).toBe(1);
  });

  it('exportRawSamples 返回窗口内原始样本（总览与维度）', () => {
    const watchdog = new PerfWatchdog({ now: () => 1_000 });
    watchdog.record('rpc', 50);
    watchdog.record('rpc', 60);
    watchdog.record('rpc', 70, {
      routeGroup: 'computer',
      ioClass: 'normal',
      stream: false,
    });
    const raw = watchdog.exportRawSamples();
    expect(raw.capturedAt).toBe(1_000);
    expect(raw.metrics.rpc).toEqual([50, 60, 70]);
    expect(Object.values(raw.dimensions)[0]).toEqual([70]);
  });

  it('resetMetrics 清空窗口与冷却状态', () => {
    const clock = createClock();
    const alerts: PerfAlert[] = [];
    const watchdog = new PerfWatchdog({
      now: clock.now,
      thresholds: { heap: { limit: 1, mode: 'latest' } },
      onAlert: (alert) => alerts.push(alert),
    });
    watchdog.record('heap', 10);
    watchdog.resetMetrics();
    expect(watchdog.getSampleCount('heap')).toBe(0);
    watchdog.record('heap', 10);
    expect(alerts).toHaveLength(2);
  });
});

describe('PerfWatchdog 阈值配置', () => {
  it('默认阈值覆盖启动/RPC/索引/LSP/heap/handles/eventloop/rendererHeap/rendererNodes', () => {
    const metrics: PerfMetricName[] = [...PERF_METRIC_NAMES];
    expect(metrics).toEqual([
      'startup',
      'rpc',
      'index',
      'lsp',
      'heap',
      'handles',
      'eventloop',
      'rendererHeap',
      'rendererNodes',
    ]);
    for (const metric of metrics) {
      expect(DEFAULT_PERF_THRESHOLDS[metric].limit).toBeGreaterThan(0);
    }
  });
});
