/**
 * 运行时采样节流测试：常频采样、连续失败降频、窗口到期恢复、过期丢弃与有界钳制
 */

import { PerfSamplingGovernor } from '../perfSamplingGovernor';

describe('PerfSamplingGovernor 常频采样', () => {
  it('正常态每个 tick 采样并累计统计', () => {
    const governor = new PerfSamplingGovernor({ sampleIntervalMs: 1_000, freshnessMs: 5_000 });
    expect(governor.beginTick(0).kind).toBe('sample');
    expect(governor.beginTick(1_000).kind).toBe('sample');
    const stats = governor.snapshot();
    expect(stats.state).toBe('normal');
    expect(stats.ticks).toBe(2);
    expect(stats.sampled).toBe(2);
    expect(stats.skipped).toBe(0);
    expect(stats.discarded).toBe(0);
    expect(stats.degraded).toBe(false);
  });
});

describe('PerfSamplingGovernor 降频窗口', () => {
  it('连续失败达阈值进入降频并按放大间隔跳过 tick', () => {
    const governor = new PerfSamplingGovernor({
      sampleIntervalMs: 1_000,
      downgradeFactor: 4,
      downgradeWindowMs: 10_000,
      failureThreshold: 2,
      freshnessMs: 100_000,
    });
    governor.beginTick(0);
    governor.recordFailure(0, 'boom-1');
    governor.beginTick(1_000);
    governor.recordFailure(1_000, 'boom-2');
    const downgraded = governor.snapshot();
    expect(downgraded.state).toBe('downgraded');
    expect(downgraded.effectiveIntervalMs).toBe(4_000);
    expect(downgraded.downgrades).toBe(1);
    expect(downgraded.degraded).toBe(true);

    expect(governor.beginTick(2_000).kind).toBe('skip');
    expect(governor.beginTick(5_000).kind).toBe('sample');
    const stats = governor.snapshot();
    expect(stats.skipped).toBe(1);
    expect(stats.sampled).toBe(3);
    expect(stats.failures).toBe(2);
  });

  it('窗口到期后恢复常频并强制重采一次', () => {
    const governor = new PerfSamplingGovernor({
      sampleIntervalMs: 1_000,
      downgradeWindowMs: 10_000,
      failureThreshold: 1,
      freshnessMs: 100_000,
    });
    governor.beginTick(0);
    governor.recordFailure(0, 'boom');
    expect(governor.snapshot().state).toBe('downgraded');
    const decision = governor.beginTick(10_000);
    expect(decision.kind).toBe('sample');
    expect(decision.state).toBe('normal');
    expect(decision.nextSampleAt).toBeNull();
    const stats = governor.snapshot();
    expect(stats.recoveries).toBe(1);
    expect(stats.degraded).toBe(false);
  });

  it('降频中采样成功立即恢复常频', () => {
    const governor = new PerfSamplingGovernor({
      sampleIntervalMs: 1_000,
      downgradeFactor: 2,
      failureThreshold: 1,
      freshnessMs: 100_000,
    });
    governor.beginTick(0);
    governor.recordFailure(0, 'boom');
    expect(governor.beginTick(2_000).kind).toBe('sample');
    governor.recordSuccess(2_000);
    const stats = governor.snapshot();
    expect(stats.state).toBe('normal');
    expect(stats.recoveries).toBe(1);
    expect(stats.lastFailureMessage).toBe('boom');
    expect(stats.degraded).toBe(false);
  });
});

describe('PerfSamplingGovernor 过期丢弃', () => {
  it('tick 间隔超过新鲜度即丢弃且不产生采样尝试', () => {
    const governor = new PerfSamplingGovernor({ sampleIntervalMs: 1_000, freshnessMs: 5_000 });
    expect(governor.beginTick(0).kind).toBe('sample');
    const decision = governor.beginTick(6_000);
    expect(decision.kind).toBe('discard');
    expect(decision.stale).toBe(true);
    expect(decision.state).toBe('normal');
    expect(governor.snapshot().degraded).toBe(true);

    expect(governor.beginTick(7_000).kind).toBe('sample');
    const stats = governor.snapshot();
    expect(stats.discarded).toBe(1);
    expect(stats.lastDiscardedAt).toBe(6_000);
    expect(stats.sampled).toBe(2);
    expect(stats.ticks).toBe(3);
    expect(stats.degraded).toBe(false);
  });
});

describe('PerfSamplingGovernor 有界配置', () => {
  it('降频倍率与有效间隔被钳制在上限内', () => {
    const governor = new PerfSamplingGovernor({
      sampleIntervalMs: 1_000,
      downgradeFactor: 999,
      maxIntervalMs: 8_000,
    });
    expect(governor.snapshot().effectiveIntervalMs).toBe(8_000);
  });

  it('倍率下限为 1 且过小窗口被抬到最小窗口', () => {
    const governor = new PerfSamplingGovernor({
      sampleIntervalMs: 1_000,
      downgradeFactor: 0.1,
      downgradeWindowMs: 1,
      failureThreshold: 1,
    });
    expect(governor.snapshot().effectiveIntervalMs).toBe(1_000);
    governor.beginTick(0);
    governor.recordFailure(0, 'boom');
    expect(governor.snapshot().downgradeUntil).toBe(1_000);
  });
});
