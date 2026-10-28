/**
 * yunaCompactionTriggers 测试 — compaction_evaluated 观测发射 + A5 决策默认/否决/强制路径
 */
import {
  resetStrategyBusForTest,
  subscribeDecision,
  subscribeObserve,
} from '../../../core/strategy-events/strategyEventBus';
import {
  STRATEGY_DECISION_COMPACTION,
  STRATEGY_OBSERVE_COMPACTION_EVALUATED,
} from '../../../core/strategy-events/eventTypes';
import type { StrategyObserveEvent } from '../../../core/strategy-events/sharedEvents';
import { evaluateCompactionTrigger } from '../yunaCompactionTriggers';

beforeEach(() => {
  resetStrategyBusForTest();
});

describe('compaction_evaluated 观测发射', () => {
  it('阈值判定命中 → 发射评估快照（tokenRatio/wouldTrigger/reasons 形状正确）', async () => {
    const events: StrategyObserveEvent<string, unknown>[] = [];
    const unsub = subscribeObserve(STRATEGY_OBSERVE_COMPACTION_EVALUATED, (event) => {
      events.push(event);
    }, { source: 'test' });
    const result = await evaluateCompactionTrigger({
      trigger: 'mid-turn',
      usedTokens: 900,
      thresholdTokens: 1000,
    });
    unsub();
    expect(events).toHaveLength(1);
    expect(events[0]!.type).toBe('compaction_evaluated');
    expect(events[0]!.data).toEqual({
      tokenRatio: 0.9,
      wouldTrigger: true,
      reasons: ['band-budget', 'mid-turn'],
    });
    expect(events[0]!.context.ts).toBeGreaterThan(0);
    // info 观测不改变判定结论
    expect(result.trigger).toBe('mid-turn');
    expect(result.shouldCompact).toBe(true);
  });

  it('阈值未知（非正数）→ 按饱和比例计且标记 threshold 档原因', async () => {
    const events: StrategyObserveEvent<string, unknown>[] = [];
    const unsub = subscribeObserve(STRATEGY_OBSERVE_COMPACTION_EVALUATED, (event) => {
      events.push(event);
    }, { source: 'test' });
    await evaluateCompactionTrigger({ trigger: 'idle', usedTokens: 100, thresholdTokens: 0 });
    unsub();
    expect(events[0]!.data).toMatchObject({ tokenRatio: 1, reasons: ['band-summary', 'idle'] });
  });

  it('未触发（none）→ wouldTrigger=false 且不派发阻塞（无订阅者直接返回默认）', async () => {
    const events: StrategyObserveEvent<string, unknown>[] = [];
    const unsub = subscribeObserve(STRATEGY_OBSERVE_COMPACTION_EVALUATED, (event) => {
      events.push(event);
    }, { source: 'test' });
    const result = await evaluateCompactionTrigger({ trigger: 'none', usedTokens: 100, thresholdTokens: 1000 });
    unsub();
    expect(events).toHaveLength(1);
    expect(events[0]!.data).toMatchObject({ wouldTrigger: false, reasons: [] });
    expect(result.trigger).toBe('none');
    expect(result.shouldCompact).toBe(false);
  });
});

describe('A5 compaction_decision 决策钩子', () => {
  it('无订阅者 → 返回机制层默认判定（与既有触发行为逐位一致）', async () => {
    const result = await evaluateCompactionTrigger({ trigger: 'mid-turn', usedTokens: 960, thresholdTokens: 1000 });
    expect(result.trigger).toBe('mid-turn');
    expect(result.shouldCompact).toBe(true);
  });

  it('订阅者否决（shouldCompact=false）→ 触发判定回落 none', async () => {
    const unsub = subscribeDecision(STRATEGY_DECISION_COMPACTION, () => ({
      shouldCompact: false,
      tokenRatio: 0.96,
      reasons: ['band-summary'],
    }), { source: 'veto' });
    const result = await evaluateCompactionTrigger({ trigger: 'mid-turn', usedTokens: 960, thresholdTokens: 1000 });
    unsub();
    expect(result.trigger).toBe('none');
    expect(result.shouldCompact).toBe(false);
  });

  it('订阅者强制（none 被覆盖为压缩）→ 按轮内裁剪推进', async () => {
    const unsub = subscribeDecision(STRATEGY_DECISION_COMPACTION, () => ({
      shouldCompact: true,
      tokenRatio: 0.1,
      reasons: ['forced'],
    }), { source: 'force' });
    const result = await evaluateCompactionTrigger({ trigger: 'none', usedTokens: 100, thresholdTokens: 1000 });
    unsub();
    expect(result.trigger).toBe('mid-turn');
    expect(result.shouldCompact).toBe(true);
  });

  it('订阅者返回 null（不干预）→ 默认判定生效', async () => {
    const unsub = subscribeDecision(STRATEGY_DECISION_COMPACTION, () => null, { source: 'noop' });
    const result = await evaluateCompactionTrigger({ trigger: 'mid-turn', usedTokens: 960, thresholdTokens: 1000 });
    unsub();
    expect(result.trigger).toBe('mid-turn');
  });
});
