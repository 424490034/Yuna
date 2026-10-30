/**
 * contextUsageRuntimeCore 测试 — usage 锚定用量计量与越界观测打点。
 *
 * 覆盖：锚定值优先于纯估算、无回执回退估算、缓存字段不重复计数、
 * 越界发射压缩评估观测事件（none 档零发射）。
 */
import {
  STRATEGY_OBSERVE_COMPACTION_EVALUATED,
  type CompactionEvaluatedPayload,
} from '../../../core/strategy-events/eventTypes';
import type { StrategyObserveEvent } from '../../../core/strategy-events/sharedEvents';
import { resetStrategyBusForTest, subscribeObserve } from '../../../core/strategy-events/strategyEventBus';
import {
  isUsableUsageReceipt,
  meterContextUsage,
  reportUsageBoundary,
  resolveUsageAnchorTokens,
} from '../contextUsageRuntimeCore';

/** 压缩评估观测事件（订阅断言用） */
type CompactionObserveEvent = StrategyObserveEvent<string, CompactionEvaluatedPayload>;

describe('contextUsageRuntimeCore 锚定计量', () => {
  it('有回执时锚定值优先于纯估算', () => {
    const metering = meterContextUsage({
      usage: { inputTokens: 100_000, cacheReadTokens: 60_000, cacheWriteTokens: 5_000 },
      deltaTokens: 2_000,
      fallbackEstimateTokens: 150_000,
    });
    expect(metering.source).toBe('anchored');
    expect(metering.usedTokens).toBe(102_000);
  });

  it('锚基仅取回执总量，缓存字段不重复计数', () => {
    expect(resolveUsageAnchorTokens({ inputTokens: 100_000, cacheReadTokens: 60_000 })).toBe(100_000);
  });

  it('无回执时回退纯估算', () => {
    const metering = meterContextUsage({ deltaTokens: 500, fallbackEstimateTokens: 88_000 });
    expect(metering.source).toBe('estimated');
    expect(metering.usedTokens).toBe(88_000);
  });

  it('回执为 null 时同样回退纯估算', () => {
    const metering = meterContextUsage({ usage: null, deltaTokens: 0, fallbackEstimateTokens: 88_000 });
    expect(metering.source).toBe('estimated');
    expect(metering.usedTokens).toBe(88_000);
  });

  it('回执总量非正数视为无效锚回退估算', () => {
    const metering = meterContextUsage({
      usage: { inputTokens: 0, cacheReadTokens: 5_000 },
      deltaTokens: 0,
      fallbackEstimateTokens: 66_000,
    });
    expect(metering.source).toBe('estimated');
    expect(metering.usedTokens).toBe(66_000);
  });

  it('回执总量非有限值视为无效锚回退估算', () => {
    const metering = meterContextUsage({
      usage: { inputTokens: Number.NaN },
      deltaTokens: 0,
      fallbackEstimateTokens: 66_000,
    });
    expect(metering.source).toBe('estimated');
    expect(metering.usedTokens).toBe(66_000);
  });

  it('负增量按 0 处理不低估', () => {
    const metering = meterContextUsage({
      usage: { inputTokens: 50_000 },
      deltaTokens: -100,
      fallbackEstimateTokens: 1_000,
    });
    expect(metering.source).toBe('anchored');
    expect(metering.usedTokens).toBe(50_000);
  });

  it('回执总量向下取整防小数漂移', () => {
    expect(resolveUsageAnchorTokens({ inputTokens: 100.9 })).toBe(100);
  });

  it('总量为 0 的回执不构成有效锚（缓存字段仅是总量子集）', () => {
    expect(isUsableUsageReceipt({ inputTokens: 0, cacheReadTokens: 5_000 })).toBe(false);
    expect(isUsableUsageReceipt(undefined)).toBe(false);
    expect(isUsableUsageReceipt(null)).toBe(false);
  });
});

describe('contextUsageRuntimeCore 越界观测打点', () => {
  afterEach(() => {
    resetStrategyBusForTest();
  });

  it('budget 档发射压缩评估观测事件', () => {
    const received: CompactionObserveEvent[] = [];
    const off = subscribeObserve(
      STRATEGY_OBSERVE_COMPACTION_EVALUATED,
      (event: CompactionObserveEvent) => {
        received.push(event);
      },
      { source: 'contextUsageRuntimeCore-test' },
    );
    reportUsageBoundary({
      band: 'budget',
      usedTokens: 90_000,
      thresholdTokens: 100_000,
      source: 'anchored',
      threadId: 'thread-1',
    });
    off();
    expect(received).toHaveLength(1);
    expect(received[0].type).toBe('compaction_evaluated');
    expect(received[0].data.wouldTrigger).toBe(true);
    expect(received[0].data.tokenRatio).toBeCloseTo(0.9);
    expect(received[0].data.reasons).toContain('usage-anchored');
    expect(received[0].data.reasons).toContain('band:budget');
    expect(received[0].context.threadId).toBe('thread-1');
  });

  it('summary 档同样发射且带档位原因', () => {
    const received: CompactionObserveEvent[] = [];
    const off = subscribeObserve(
      STRATEGY_OBSERVE_COMPACTION_EVALUATED,
      (event: CompactionObserveEvent) => {
        received.push(event);
      },
      { source: 'contextUsageRuntimeCore-test' },
    );
    reportUsageBoundary({
      band: 'summary',
      usedTokens: 960_000,
      thresholdTokens: 1_000_000,
      source: 'estimated',
    });
    off();
    expect(received).toHaveLength(1);
    expect(received[0].data.wouldTrigger).toBe(true);
    expect(received[0].data.reasons).not.toContain('usage-anchored');
    expect(received[0].data.reasons).toContain('band:summary');
  });

  it('none 档不发射事件', () => {
    const received: CompactionObserveEvent[] = [];
    const off = subscribeObserve(
      STRATEGY_OBSERVE_COMPACTION_EVALUATED,
      (event: CompactionObserveEvent) => {
        received.push(event);
      },
      { source: 'contextUsageRuntimeCore-test' },
    );
    reportUsageBoundary({
      band: 'none',
      usedTokens: 100,
      thresholdTokens: 100_000,
      source: 'estimated',
    });
    off();
    expect(received).toHaveLength(0);
  });

  it('阈值未知时 tokenRatio 以饱和值 1 上报', () => {
    const received: CompactionObserveEvent[] = [];
    const off = subscribeObserve(
      STRATEGY_OBSERVE_COMPACTION_EVALUATED,
      (event: CompactionObserveEvent) => {
        received.push(event);
      },
      { source: 'contextUsageRuntimeCore-test' },
    );
    reportUsageBoundary({ band: 'summary', usedTokens: 5_000, thresholdTokens: 0 });
    off();
    expect(received).toHaveLength(1);
    expect(received[0].data.tokenRatio).toBe(1);
  });
});
