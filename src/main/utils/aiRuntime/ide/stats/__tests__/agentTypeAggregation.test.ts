/**
 * @jest-environment node
 */
// info 代理来源维度：合法类型归一、未知归并 unknown、账本/rollup/看板聚合一致

import {
  normalizeAgentType,
  normalizeAgentTypeValue,
  resolveAgentType,
} from '../usageEventClassCore';
import { normalizeUsageJournalRecord, type UsageJournalRecord } from '../usageJournalCore';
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

/** 账本记录规范化为非空记录 */
function journalRecord(value: unknown): UsageJournalRecord {
  const record = normalizeUsageJournalRecord(value);
  if (!record) {
    throw new Error('测试记录应当有效');
  }
  return record;
}

describe('代理来源归一化', () => {
  it('已定义类型按去空白/小写归一', () => {
    expect(normalizeAgentType('main')).toBe('main');
    expect(normalizeAgentType(' SubAgent ')).toBe('subagent');
    expect(normalizeAgentType('ADVISOR')).toBe('advisor');
    expect(normalizeAgentTypeValue(' Advisor ')).toEqual({ agentType: 'advisor' });
  });

  it('未知/空/null/非字符串统一归为 unknown', () => {
    expect(normalizeAgentType('scout')).toBe('unknown');
    expect(normalizeAgentType('   ')).toBe('unknown');
    expect(normalizeAgentType('')).toBe('unknown');
    expect(normalizeAgentType(null)).toBe('unknown');
    expect(normalizeAgentType(undefined)).toBe('unknown');
    expect(normalizeAgentType(42)).toBe('unknown');
  });

  it('未知非空原始值保留用于诊断，已归一值不保留', () => {
    expect(normalizeAgentTypeValue(' Scout ')).toEqual({ agentType: 'unknown', raw: 'Scout' });
    expect(normalizeAgentTypeValue('unknown')).toEqual({ agentType: 'unknown' });
    expect(normalizeAgentTypeValue('')).toEqual({ agentType: 'unknown' });
  });

  it('显式合法值优先，未知显式值不回落用途映射', () => {
    expect(resolveAgentType({ agentType: 'advisor', purpose: 'subagent' })).toBe('advisor');
    expect(resolveAgentType({ agentType: ' SCOUT ', purpose: 'subagent' })).toBe('unknown');
    expect(resolveAgentType({ purpose: 'subagent' })).toBe('subagent');
    expect(resolveAgentType({ purpose: 'team' })).toBe('subagent');
    expect(resolveAgentType({ purpose: 'turn' })).toBe('main');
    expect(resolveAgentType({})).toBe('main');
  });
});

describe('账本代理来源规范化', () => {
  it('合法值去空白/大小写归一', () => {
    expect(journalRecord({ at: 1, modelId: 'm', agentType: ' SubAgent ' }).agentType).toBe(
      'subagent',
    );
  });

  it('未知值归一 unknown 并保留原始值', () => {
    const record = journalRecord({ at: 1, modelId: 'm', agentType: ' Scout ' });
    expect(record.agentType).toBe('unknown');
    expect(record.agentTypeRaw).toBe('Scout');
  });

  it('空值与 null 归一 unknown 且无原始值', () => {
    expect(journalRecord({ at: 1, modelId: 'm', agentType: '   ' })).toEqual({
      at: 1,
      modelId: 'm',
      agentType: 'unknown',
    });
    expect(journalRecord({ at: 1, modelId: 'm', agentType: null })).toEqual({
      at: 1,
      modelId: 'm',
      agentType: 'unknown',
    });
  });

  it('旧记录缺省字段保持缺省以走用途映射', () => {
    const record = journalRecord({ at: 1, modelId: 'm', purpose: 'team' });
    expect(record.agentType).toBeUndefined();
    expect(record.agentTypeRaw).toBeUndefined();
  });
});

describe('代理来源聚合', () => {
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

  it('未知与脏类型统一归入 unknown，不污染已知类型', () => {
    const records = [
      { at: 1, modelId: 'm', input: 10, agentType: 'main' },
      { at: 2, modelId: 'm', input: 20, agentType: ' SCOUT ' },
      { at: 3, modelId: 'm', input: 30, agentType: 'seance' },
      { at: 4, modelId: 'm', input: 40, agentType: '   ' },
    ].map(journalRecord);
    const result = aggregateUsageJournal(records);
    const requests = new Map(result.byAgentType.map((row) => [row.agentType, row.requests]));
    expect(requests.get('main')).toBe(1);
    expect(requests.get('unknown')).toBe(3);
    expect([...requests.keys()].sort()).toEqual(['main', 'unknown']);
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

  it('rollup 脏来源归入 unknown，不新增脏桶', () => {
    const dirty = journalRecordToUsageEventFacts(
      journalRecord({ at: 1, modelId: 'm', input: 10, agentType: 'scout' }),
    );
    const legacy = journalRecordToUsageEventFacts({ at: 2, modelId: 'm', input: 5 });
    const facts = buildUsageFactsByAgentType([dirty, legacy]);
    expect(facts.get('unknown')?.inputTokens).toBe(10);
    expect(facts.get('main')?.inputTokens).toBe(5);
    expect([...facts.keys()].sort()).toEqual(['main', 'unknown']);
  });

  it('看板按代理来源聚合与总量一致', () => {
    const result = buildCostDashboard({
      events: [
        event({ at: 1, agentType: 'main', input: 10 }),
        event({ at: 2, purpose: 'subagent', input: 20 }),
        event({ at: 3, agentType: 'advisor', input: 30 }),
        event({ at: 4, agentType: 'unknown', input: 40 }),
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
    expect(tokens.get('unknown')).toBe(40);
    expect(result.totals.turnCount).toBe(4);
  });
});
