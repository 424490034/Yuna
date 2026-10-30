/**
 * auto-thinking 分类器拒答观测接线测试 — 拒绝回退发生时发射 error_classified 观测（U4）
 */
import {
  isAutoThinkingRefusal,
  parseAutoThinkingDifficulty,
} from '../autoThinkingCore';
import {
  resetStrategyBusForTest,
  subscribeObserve,
} from '../../../core/strategy-events/strategyEventBus';
import { STRATEGY_OBSERVE_ERROR_CLASSIFIED } from '../../../core/strategy-events/eventTypes';
import type { StrategyObserveEvent } from '../../../core/strategy-events/sharedEvents';

beforeEach(() => {
  resetStrategyBusForTest();
});

describe('分类器拒答观测发射（U4）', () => {
  it('拒绝话术 → 发射一条观测事件并返回 refusal（回退触发标记）', () => {
    const events: StrategyObserveEvent<string, unknown>[] = [];
    const unsub = subscribeObserve(STRATEGY_OBSERVE_ERROR_CLASSIFIED, (event) => {
      events.push(event);
    }, { source: 'test' });
    const refusalText = 'Sorry, I cannot help with that request.';
    expect(isAutoThinkingRefusal(refusalText)).toBe(true);
    const parsed = parseAutoThinkingDifficulty(refusalText);
    unsub();
    expect(parsed).toBe('refusal');
    expect(events).toHaveLength(1);
    expect(events[0]!.data).toMatchObject({
      phase: 'auto-thinking-classifier',
      action: 'refusal-fallback',
      retryable: true,
      cont: false,
    });
  });

  it('正常档位输出 → 不发射（仅拒答路径打点）', () => {
    const events: StrategyObserveEvent<string, unknown>[] = [];
    const unsub = subscribeObserve(STRATEGY_OBSERVE_ERROR_CLASSIFIED, (event) => {
      events.push(event);
    }, { source: 'test' });
    expect(parseAutoThinkingDifficulty('high')).toBe('high');
    expect(parseAutoThinkingDifficulty('这个问题比较复杂')).toBe('high');
    unsub();
    expect(events).toHaveLength(0);
  });
});
