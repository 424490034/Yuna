/**
 * usageJournalAggregate 测试：分模型/用途/side channel/跨天聚合与 rollup 桥接
 */

import { HOUR_MS } from '../usageRollupCore';
import {
  aggregateUsageJournal,
  buildUsageRollupFromJournal,
  journalRecordToUsageEventFacts,
  type UsageJournalAggregate,
} from '../usageJournalAggregate';
import type { UsageJournalRecord } from '../usageJournalCore';

/** 本地某日正午时间戳（避免时区导致跨天边界漂移） */
function localNoon(year: number, monthIndex: number, day: number): number {
  return new Date(year, monthIndex, day, 12, 0, 0, 0).getTime();
}

/** 取某类别 side channel 行 */
function sideRow(
  aggregate: UsageJournalAggregate,
  category: string,
  decision: boolean,
): UsageJournalAggregate['bySideChannel'][number] | undefined {
  return aggregate.bySideChannel.find(
    (row) => row.category === category && row.decision === decision,
  );
}

describe('usageJournalAggregate', () => {
  it('空数据返回全零与空分组', () => {
    const result = aggregateUsageJournal([]);
    expect(result.total).toEqual({
      requests: 0,
      failed: 0,
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      totalTokens: 0,
      costTotal: 0,
      aiuNano: null,
    });
    expect(result.byModel).toEqual([]);
    expect(result.byPurpose).toEqual([]);
    expect(result.bySideChannel).toEqual([]);
    expect(result.byDay).toEqual([]);
    expect(result.hourly).toEqual([]);
  });

  it('按模型（含 provider）累计用量与失败', () => {
    const records: UsageJournalRecord[] = [
      { at: 10, modelId: 'a', providerId: 'p1', input: 100, output: 20 },
      { at: 20, modelId: 'a', providerId: 'p1', input: 50, output: 10, errorMessage: 'x' },
      { at: 30, modelId: 'a', providerId: 'p2', input: 5, output: 1 },
      { at: 40, modelId: 'b', input: 1, output: 1 },
    ];
    const result = aggregateUsageJournal(records);
    expect(result.total).toMatchObject({
      requests: 4,
      failed: 1,
      inputTokens: 156,
      outputTokens: 32,
      totalTokens: 188,
    });
    expect(result.byModel).toHaveLength(3);
    expect(result.byModel[0]).toMatchObject({
      modelId: 'a',
      providerId: 'p1',
      requests: 2,
      failed: 1,
      totalTokens: 180,
    });
  });

  it('按用途归一缺省为 turn', () => {
    const result = aggregateUsageJournal([
      { at: 1, modelId: 'm', input: 1 },
      { at: 2, modelId: 'm', purpose: ' Turn ', input: 2 },
      { at: 3, modelId: 'm', purpose: 'title', input: 3 },
    ]);
    expect(result.byPurpose.map((row) => [row.purpose, row.requests])).toEqual([
      ['turn', 2],
      ['title', 1],
    ]);
  });

  it('side channel 按类别与判定模型分列，会话轮次不入列', () => {
    const result = aggregateUsageJournal([
      { at: 1, modelId: 'main', purpose: 'turn', input: 100 },
      { at: 2, modelId: 'tiny', purpose: 'title', input: 10 },
      { at: 3, modelId: 'judge', purpose: 'judge', api: 'typesafe', input: 7 },
      { at: 4, modelId: 'judge-lm', purpose: 'judge', api: 'anthropic-messages', input: 3 },
      { at: 5, modelId: 'warm', purpose: 'cache-warm:extension', input: 9 },
    ]);
    expect(sideRow(result, 'title', false)).toMatchObject({ requests: 1, inputTokens: 10 });
    expect(sideRow(result, 'judge', true)).toMatchObject({ requests: 1, inputTokens: 7 });
    expect(sideRow(result, 'judge', false)).toMatchObject({ requests: 1, inputTokens: 3 });
    expect(sideRow(result, 'cache', false)).toMatchObject({ requests: 1, inputTokens: 9 });
    expect(result.bySideChannel.reduce((sum, row) => sum + row.requests, 0)).toBe(4);
  });

  it('跨天按本地日分桶并升序', () => {
    const day1 = localNoon(2026, 0, 1);
    const day2 = localNoon(2026, 0, 2);
    const result = aggregateUsageJournal([
      { at: day2, modelId: 'm', input: 20, output: 5 },
      { at: day1, modelId: 'm', input: 10, output: 2 },
      { at: day1 + 1000, modelId: 'm', input: 1, output: 1 },
    ]);
    expect(result.byDay.map((row) => row.day)).toEqual(['2026-01-01', '2026-01-02']);
    expect(result.byDay[0]).toMatchObject({ requests: 2, inputTokens: 11, outputTokens: 3 });
    expect(result.byDay[1]).toMatchObject({ requests: 1, inputTokens: 20 });
  });

  it('aiuNano 缺省为 null（未知），显式 0 为有效 0', () => {
    const unknown = aggregateUsageJournal([{ at: 1, modelId: 'm', input: 1 }]);
    expect(unknown.total.aiuNano).toBeNull();
    const zero = aggregateUsageJournal([{ at: 1, modelId: 'm', aiuNano: 0 }]);
    expect(zero.total.aiuNano).toBe(0);
    expect(zero.byModel[0]?.aiuNano).toBe(0);
  });

  it('多记录 aiuNano 求和，畸形值使合计为 null 但保留请求数', () => {
    const valid = aggregateUsageJournal([
      { at: 1, modelId: 'a', aiuNano: 436_590_000 },
      { at: 2, modelId: 'b', aiuNano: 6_790_000 },
    ]);
    expect(valid.total.aiuNano).toBe(443_380_000);
    expect(valid.total.requests).toBe(2);

    const malformed = aggregateUsageJournal([
      { at: 1, modelId: 'a', aiuNano: 436_590_000 },
      { at: 2, modelId: 'b', aiuNano: Number.NaN },
      { at: 3, modelId: 'c', aiuNano: -1 },
    ]);
    expect(malformed.total.aiuNano).toBeNull();
    expect(malformed.total.requests).toBe(3);
  });

  it('记录可转 rollup 事实并按小时聚合', () => {
    const hour0 = 1_700_000_000_000 - (1_700_000_000_000 % HOUR_MS);
    const record: UsageJournalRecord = {
      at: hour0 + 1,
      modelId: 'm',
      input: 100,
      output: 20,
      cacheRead: 10,
      durationMs: 1000,
      ttftMs: 200,
      costTotal: 0.01,
    };
    expect(journalRecordToUsageEventFacts(record)).toMatchObject({
      at: hour0 + 1,
      input: 100,
      output: 20,
      cacheRead: 10,
      failed: false,
      durationMs: 1000,
      ttftMs: 200,
      costTotal: 0.01,
    });
    const rollup = buildUsageRollupFromJournal([
      record,
      { at: hour0 + 2, modelId: 'm', input: 5, output: 1 },
    ]);
    expect(rollup.size).toBe(1);
    expect(rollup.get(hour0)).toMatchObject({
      requests: 2,
      inputTokens: 105,
      outputTokens: 21,
      cacheReadTokens: 10,
    });
    // info 聚合结果直接携带小时 rollup，查询侧无需重复构建
    const aggregate = aggregateUsageJournal([
      record,
      { at: hour0 + 2, modelId: 'm', input: 5, output: 1 },
    ]);
    expect(aggregate.hourly).toHaveLength(1);
    expect(aggregate.hourly[0]).toMatchObject({
      hour: hour0,
      facts: { requests: 2, inputTokens: 105 },
    });
  });

  it('审批审计记录只合并审批视图，不污染用量与小时 rollup', () => {
    const result = aggregateUsageJournal([
      { at: 1, modelId: 'm', input: 10, output: 2 },
      {
        at: 2,
        modelId: 'tool-approval',
        entryKind: 'approval',
        toolApprovals: [
          {
            toolCallId: 'call-1',
            sessionFile: 's.jsonl',
            folder: 's',
            toolName: 'run_command',
            requestedAt: 1,
          },
        ],
      },
      {
        at: 3,
        modelId: 'tool-approval',
        entryKind: 'approval',
        toolApprovals: [
          {
            toolCallId: 'call-1',
            sessionFile: 's.jsonl',
            folder: 's',
            toolName: 'run_command',
            approved: false,
            resolvedAt: 3,
          },
        ],
      },
    ]);
    // info 审批记录不进入请求数与 token/小时 rollup
    expect(result.total.requests).toBe(1);
    expect(result.total.inputTokens).toBe(10);
    expect(result.hourly).toHaveLength(1);
    expect(result.hourly[0]?.facts.requests).toBe(1);
    // info 跨增量按 (sessionFile, toolCallId) 合并，后到 approved=false 有效
    expect(result.approvals).toHaveLength(1);
    expect(result.approvals[0]).toMatchObject({
      toolCallId: 'call-1',
      requestedAt: 1,
      resolvedAt: 3,
      approved: false,
    });
  });
});
