/**
 * 压缩决策钩子接线测试 — 阈值档位与小窗护栏结论进入 compaction_evaluated 快照；字段缺省零漂移
 */
import {
  resetStrategyBusForTest,
  subscribeObserve,
} from '../../../core/strategy-events/strategyEventBus';
import { STRATEGY_OBSERVE_COMPACTION_EVALUATED } from '../../../core/strategy-events/eventTypes';
import type { StrategyObserveEvent } from '../../../core/strategy-events/sharedEvents';
import { evaluateCompactionTrigger } from '../yunaCompactionTriggers';

beforeEach(() => {
  resetStrategyBusForTest();
});

/** 订阅观测事件并执行一次评估，返回快照数据与最终判定 */
async function evaluateOnce(input: Parameters<typeof evaluateCompactionTrigger>[0]) {
  const events: StrategyObserveEvent<string, unknown>[] = [];
  const unsub = subscribeObserve(STRATEGY_OBSERVE_COMPACTION_EVALUATED, (event) => {
    events.push(event);
  }, { source: 'test' });
  const result = await evaluateCompactionTrigger(input);
  unsub();
  return { data: events[0]!.data, result };
}

describe('W1 阈值档位进入快照', () => {
  it('提供窗口 → 原因集带 tier-<档位>，触发判定不受影响', async () => {
    const { data, result } = await evaluateOnce({
      trigger: 'mid-turn',
      usedTokens: 900,
      thresholdTokens: 1000,
      contextWindowTokens: 200_000,
    });
    expect(data).toMatchObject({
      wouldTrigger: true,
      reasons: ['band-budget', 'mid-turn', 'tier-standard'],
    });
    expect(result.shouldCompact).toBe(true);
    expect(result.trigger).toBe('mid-turn');
  });

  it('窗口未知（非正数）→ 标记统一公式回退', async () => {
    const { data } = await evaluateOnce({
      trigger: 'none',
      usedTokens: 100,
      thresholdTokens: 1000,
      contextWindowTokens: 0,
    });
    expect(data).toMatchObject({ wouldTrigger: false, reasons: ['threshold-fallback'] });
  });
});

describe('W2 小窗护栏进入判定链', () => {
  it('小窗 + 冷却期内 → 抑制触发并带 guard-cooldown 原因', async () => {
    const { data, result } = await evaluateOnce({
      trigger: 'mid-turn',
      usedTokens: 900,
      thresholdTokens: 1000,
      contextWindowTokens: 32_000,
      lastCompactAt: 5_000,
      now: 6_000,
    });
    expect(data).toMatchObject({
      wouldTrigger: false,
      reasons: ['band-budget', 'mid-turn', 'tier-tiny', 'guard-cooldown'],
    });
    expect(result.trigger).toBe('none');
    expect(result.shouldCompact).toBe(false);
  });

  it('冷却期过后 → 护栏解除恢复触发', async () => {
    const { data, result } = await evaluateOnce({
      trigger: 'mid-turn',
      usedTokens: 900,
      thresholdTokens: 1000,
      contextWindowTokens: 32_000,
      lastCompactAt: 5_000,
      now: 5_000 + 60_000,
    });
    expect(data).toMatchObject({
      wouldTrigger: true,
      reasons: ['band-budget', 'mid-turn', 'tier-tiny'],
    });
    expect(result.shouldCompact).toBe(true);
    expect(result.trigger).toBe('mid-turn');
  });

  it('大窗口冷却期内不抑制', async () => {
    const { result } = await evaluateOnce({
      trigger: 'mid-turn',
      usedTokens: 900,
      thresholdTokens: 1000,
      contextWindowTokens: 1_000_000,
      lastCompactAt: 5_000,
      now: 6_000,
    });
    expect(result.shouldCompact).toBe(true);
  });
});

describe('新增字段缺省零漂移', () => {
  it('不传窗口/压缩时刻 → 快照与既有判定逐位一致', async () => {
    const { data, result } = await evaluateOnce({
      trigger: 'mid-turn',
      usedTokens: 900,
      thresholdTokens: 1000,
    });
    expect(data).toEqual({
      tokenRatio: 0.9,
      wouldTrigger: true,
      reasons: ['band-budget', 'mid-turn'],
    });
    expect(result.shouldCompact).toBe(true);
  });
});
