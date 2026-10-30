/**
 * 策略事件清单单测：观测 12 类 + 决策 5 类常量与设计稿 §4/§5 清单一一对应
 */
import {
  STRATEGY_DECISION_CACHE_WARMING,
  STRATEGY_DECISION_COMPACTION,
  STRATEGY_DECISION_CONTINUATION,
  STRATEGY_DECISION_DIFFICULTY,
  STRATEGY_DECISION_ERROR_CLASSIFICATION,
  STRATEGY_DECISION_EVENT_TYPES,
  STRATEGY_OBSERVE_COMPACTION_EVALUATED,
  STRATEGY_OBSERVE_CONTINUATION_ROUND,
  STRATEGY_OBSERVE_DIFFICULTY_CLASSIFIED,
  STRATEGY_OBSERVE_ERROR_CLASSIFIED,
  STRATEGY_OBSERVE_EVENT_TYPES,
  STRATEGY_OBSERVE_PREFIX_MISS,
  STRATEGY_OBSERVE_SALVAGE_ROUND,
  STRATEGY_OBSERVE_TURN_FINISHED,
  STRATEGY_OBSERVE_TURN_STARTED,
  STRATEGY_OBSERVE_WARM_ABORT,
  STRATEGY_OBSERVE_WARM_HIT,
  STRATEGY_OBSERVE_WARM_MISS,
  STRATEGY_OBSERVE_WARM_SCHEDULE,
} from '../strategy-events/eventTypes';

/** 设计稿 §4 观测事件清单（12 个独立类型） */
const EXPECTED_OBSERVE_TYPES = [
  'turn_started',
  'turn_finished',
  'salvage_round',
  'warm_schedule',
  'warm_hit',
  'warm_miss',
  'warm_abort',
  'error_classified',
  'prefix_miss',
  'continuation_round',
  'difficulty_classified',
  'compaction_evaluated',
];

/** 设计稿 §5 决策事件清单（5 个） */
const EXPECTED_DECISION_TYPES = [
  'cache_warming_decision',
  'difficulty_classified_decision',
  'continuation_decision',
  'error_classification_decision',
  'compaction_decision',
];

describe('strategy event types', () => {
  it('观测事件常量与设计稿 §4 清单一一对应', () => {
    expect(STRATEGY_OBSERVE_TURN_STARTED).toBe('turn_started');
    expect(STRATEGY_OBSERVE_TURN_FINISHED).toBe('turn_finished');
    expect(STRATEGY_OBSERVE_SALVAGE_ROUND).toBe('salvage_round');
    expect(STRATEGY_OBSERVE_WARM_SCHEDULE).toBe('warm_schedule');
    expect(STRATEGY_OBSERVE_WARM_HIT).toBe('warm_hit');
    expect(STRATEGY_OBSERVE_WARM_MISS).toBe('warm_miss');
    expect(STRATEGY_OBSERVE_WARM_ABORT).toBe('warm_abort');
    expect(STRATEGY_OBSERVE_ERROR_CLASSIFIED).toBe('error_classified');
    expect(STRATEGY_OBSERVE_PREFIX_MISS).toBe('prefix_miss');
    expect(STRATEGY_OBSERVE_CONTINUATION_ROUND).toBe('continuation_round');
    expect(STRATEGY_OBSERVE_DIFFICULTY_CLASSIFIED).toBe('difficulty_classified');
    expect(STRATEGY_OBSERVE_COMPACTION_EVALUATED).toBe('compaction_evaluated');
  });

  it('观测事件类型清单完整且无重复', () => {
    expect([...STRATEGY_OBSERVE_EVENT_TYPES]).toEqual(EXPECTED_OBSERVE_TYPES);
    expect(new Set(STRATEGY_OBSERVE_EVENT_TYPES).size).toBe(12);
  });

  it('决策事件常量与设计稿 §5 清单一一对应', () => {
    expect(STRATEGY_DECISION_CACHE_WARMING).toBe('cache_warming_decision');
    expect(STRATEGY_DECISION_DIFFICULTY).toBe('difficulty_classified_decision');
    expect(STRATEGY_DECISION_CONTINUATION).toBe('continuation_decision');
    expect(STRATEGY_DECISION_ERROR_CLASSIFICATION).toBe('error_classification_decision');
    expect(STRATEGY_DECISION_COMPACTION).toBe('compaction_decision');
  });

  it('决策事件类型清单完整且无重复', () => {
    expect([...STRATEGY_DECISION_EVENT_TYPES]).toEqual(EXPECTED_DECISION_TYPES);
    expect(new Set(STRATEGY_DECISION_EVENT_TYPES).size).toBe(5);
  });
});
