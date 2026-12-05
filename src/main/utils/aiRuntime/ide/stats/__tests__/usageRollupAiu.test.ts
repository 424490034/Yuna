/**
 * @jest-environment node
 */
// info AI credits 在小时 rollup 与账本聚合间同口径：缺失/非法为未知（null），显式 0 有效

import {
  EMPTY_USAGE_FACTS,
  HOUR_MS,
  addUsageFacts,
  buildUsageRollup,
  eventToUsageFacts,
} from '../usageRollupCore';
import {
  aggregateUsageJournal,
  buildUsageRollupFromJournal,
} from '../usageJournalAggregate';
import type { UsageJournalRecord } from '../usageJournalCore';

/** 基准小时起点 */
const HOUR0 = 1_700_000_000_000 - (1_700_000_000_000 % HOUR_MS);

describe('AI credits rollup', () => {
  it('无上报为未知（null），显式 0 为有效 0', () => {
    expect(EMPTY_USAGE_FACTS.aiuNano).toBeNull();
    expect(eventToUsageFacts({ at: 1 }).aiuNano).toBeNull();
    expect(eventToUsageFacts({ at: 1, aiuNano: 0 }).aiuNano).toBe(0);
  });

  it('非法值按未知处理，不降级为 0', () => {
    expect(eventToUsageFacts({ at: 1, aiuNano: Number.NaN }).aiuNano).toBeNull();
    expect(eventToUsageFacts({ at: 1, aiuNano: -1 }).aiuNano).toBeNull();
  });

  it('合计时未知不覆盖已知，已知值相加', () => {
    const left = eventToUsageFacts({ at: 1, aiuNano: 5 });
    const right = eventToUsageFacts({ at: 2, aiuNano: 7 });
    expect(addUsageFacts(left, right).aiuNano).toBe(12);
    expect(addUsageFacts(left, EMPTY_USAGE_FACTS).aiuNano).toBe(5);
    expect(addUsageFacts(EMPTY_USAGE_FACTS, EMPTY_USAGE_FACTS).aiuNano).toBeNull();
  });

  it('rollup 与账本 live 聚合同口径', () => {
    const records: UsageJournalRecord[] = [
      { at: HOUR0 + 1, modelId: 'm', input: 10, aiuNano: 5 },
      { at: HOUR0 + 2, modelId: 'm', input: 10, aiuNano: 0 },
      { at: HOUR0 + 3, modelId: 'm', input: 10 },
    ];
    const live = aggregateUsageJournal(records);
    expect(live.total.aiuNano).toBe(5);
    const rollup = buildUsageRollupFromJournal(records);
    expect(rollup.get(HOUR0)?.aiuNano).toBe(5);
    // info 直接按事件构建 rollup 时同样保持 5（0 有效、缺失未知）
    const direct = buildUsageRollup(records.map((record) => ({
      at: record.at,
      input: record.input,
      aiuNano: record.aiuNano,
    })));
    expect(direct.get(HOUR0)?.aiuNano).toBe(5);
  });
});
