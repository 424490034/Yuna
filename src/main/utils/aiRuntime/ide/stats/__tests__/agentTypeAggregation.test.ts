/**
 * @jest-environment node
 */
// info 代理来源维度：按用途映射 main/subagent/advisor，账本、rollup 与看板聚合一致

import {
  normalizeAgentType,
  resolveAgentType,
} from '../usageEventClassCore';
import { normalizeUsageJournalRecord } from '../usageJournalCore';
import {
  aggregateUsageJournal,
  journalRecordToUsageEventFacts,
} from '../usageJournalAggregate';
import { buildUsageFactsByAgentType } from '../usageRollupCore';
import { buildCostDashboard } from '../costDashboardCore';
import type { CostDashboardEvent } from '../costDashboardTypes';
import type { PeakPricingContext } from '../../../../petDesktop/petUsageCost';

/** 全局币种上下文 */
const ctx: PeakPricingContext = {
  mode: 'off',
  globalMultiplier: 1,
  globalHours: [],
  holidays: [],
  workdays: [],
  currency: 'USD',
  usdToCny: 7,
};

/** 看板事件构造 */
function event(overrides: Partial<CostDashboardEvent> = {}): CostDashboardEvent {
  return {
    at: 1000,
    modelId: 'gpt-x',
    providerId: 'prov-a',
    input: 10,
    output: 1,
    cacheRead: 0,
    cacheWrite: 0,
    ...overrides,
  };
}

describe('代理来源解析', () => {
  it('显式字段优先，其次按用途映射，缺省主代理', () => {
    expect(resolveAgentType({ agentType: 'advisor', purpose: 'subagent' })).toBe('advisor');
    expect(resolveAgentType({ purpose: 'subagent' })).toBe('subagent');
    expect(resolveAgentType({ purpose: 'team' })).toBe('subagent');
    expect(resolveAgentType({ purpose: 'turn' })).toBe('main');
    expect(resolveAgentType({})).toBe('main');
  });

  it('非法值归一为未知', () => {
    expect(normalizeAgentType('advisor')).toBe('advisor');
    expect(normalizeAgentType('other')).toBeUndefined();
    expect(normalizeAgentType(undefined)).toBeUndefined();
  });
});

describe('代理来源聚合', () => {
  it('账本规范化保留合法代理来源，丢弃非法值', () => {
    expect(normalizeUsageJournalRecord({ at: 1, modelId: 'm', agentType: 'subagent' })?.agentType).toBe('subagent');
    expect(normalizeUsageJournalRecord({ at: 1, modelId: 'm', agentType: 'x' })?.agentType).toBeUndefined();
  });

  it('账本按代理来源分组累计请求数', () => {
    const result = aggregateUsageJournal([
      { at: 1, modelId: 'm', input: 10, agentType: 'main' },
      { at: 2, modelId: 'm', input: 20, agentType: 'subagent' },
      { at: 3, modelId: 'm', input: 30, purpose: 'team' },
      { at: 4, modelId: 'm', input: 40, agentType: 'advisor' },
    ]);
    const requests = new Map(result.byAgentType.map((row) => [row.agentType, row.requests]));
    expect(requests.get('main')).toBe(1);
    expect(requests.get('subagent')).toBe(2);
    expect(requests.get('advisor')).toBe(1);
    expect(result.byAgentType.reduce((sum, row) => sum + row.requests, 0)).toBe(4);
  });

  it('rollup 事实按代理来源聚合 token', () => {
    const facts = buildUsageFactsByAgentType([
      journalRecordToUsageEventFacts({ at: 1, modelId: 'm', input: 10, agentType: 'main' }),
      journalRecordToUsageEventFacts({ at: 2, modelId: 'm', input: 20, agentType: 'subagent' }),
      journalRecordToUsageEventFacts({ at: 3, modelId: 'm', input: 5 }),
    ]);
    expect(facts.get('main')?.inputTokens).toBe(15);
    expect(facts.get('subagent')?.inputTokens).toBe(20);
  });

  it('看板按代理来源聚合与总量一致', () => {
    const result = buildCostDashboard({
      events: [
        event({ at: 1, agentType: 'main', input: 10 }),
        event({ at: 2, purpose: 'subagent', input: 20 }),
        event({ at: 3, agentType: 'advisor', input: 30 }),
      ],
      fromMs: 0,
      toMs: Number.MAX_SAFE_INTEGER,
      pricing: [],
      ctx,
    });
    const tokens = new Map(result.byAgentType.map((row) => [row.agentType, row.tokens.input]));
    expect(tokens.get('main')).toBe(10);
    expect(tokens.get('subagent')).toBe(20);
    expect(tokens.get('advisor')).toBe(30);
    expect(result.totals.turnCount).toBe(3);
  });
});
