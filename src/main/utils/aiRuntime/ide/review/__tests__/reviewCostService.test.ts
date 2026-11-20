/**
 * reviewCostService 单测 — 审查分片用量写入父会话且同键只入账一次
 */

import { createUsageLedger } from '../../chat/usageLedgerCore';
import { recordReviewShardUsages, type ReviewCostSinks } from '../reviewCostService';

/** 收集三类入账调用 */
function makeSinks(now: () => number) {
  const usageEvents: Array<Record<string, unknown>> = [];
  const turnUsages: Array<Record<string, unknown>> = [];
  const costGateTurns: Array<Record<string, unknown>> = [];
  const sinks: ReviewCostSinks = {
    recordUsageEvent: (event) => {
      usageEvents.push(event as unknown as Record<string, unknown>);
    },
    recordTurnUsage: (input) => {
      turnUsages.push(input as unknown as Record<string, unknown>);
    },
    recordCostGateTurn: (input) => {
      costGateTurns.push(input as unknown as Record<string, unknown>);
    },
    now,
    ledger: createUsageLedger(),
  };
  return { sinks, usageEvents, turnUsages, costGateTurns };
}

describe('recordReviewShardUsages — 父会话归集', () => {
  it('每个分片按父线程与用途入账，零用量分片跳过', () => {
    const { sinks, usageEvents, turnUsages, costGateTurns } = makeSinks(() => 1_000);
    const result = recordReviewShardUsages({
      threadId: 'parent-thread',
      reviewId: 'review-1',
      shards: [
        {
          shardIndex: 0,
          modelId: 'review-model',
          providerId: 'provider-a',
          usage: { inputTokens: 10, outputTokens: 2, cacheReadTokens: 4, cacheWriteTokens: 1 },
        },
        {
          shardIndex: 1,
          modelId: 'review-model',
          usage: { inputTokens: 5, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 },
        },
        {
          shardIndex: 2,
          modelId: 'review-model',
          usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 },
        },
      ],
      sinks,
    });
    expect(result.recorded).toBe(2);
    expect(result.skipped).toBe(1);
    expect(result.total).toEqual({
      inputTokens: 15,
      outputTokens: 3,
      cacheReadTokens: 4,
      cacheWriteTokens: 1,
    });
    expect(usageEvents).toHaveLength(2);
    expect(turnUsages).toHaveLength(2);
    expect(costGateTurns).toHaveLength(2);
    for (const event of usageEvents) {
      expect(event.threadId).toBe('parent-thread');
      expect(event.purpose).toBe('subagent');
      expect(String(event.usageKey)).toContain('parent-thread');
      expect(String(event.usageKey)).toContain('review-1');
    }
    expect(usageEvents[0]?.usageKey).not.toBe(usageEvents[1]?.usageKey);
    expect(turnUsages[0]?.threadId).toBe('parent-thread');
    expect(costGateTurns[0]?.nowMs).toBe(1_000);
  });

  it('同一批次重复上报不重复入账（树节点只计一次）', () => {
    const { sinks, usageEvents, turnUsages, costGateTurns } = makeSinks(() => 2_000);
    const input = {
      threadId: 'parent-thread',
      reviewId: 'review-2',
      shards: [
        {
          shardIndex: 0,
          modelId: 'review-model',
          usage: { inputTokens: 8, outputTokens: 3, cacheReadTokens: 1, cacheWriteTokens: 0 },
        },
      ],
      sinks,
    };
    const first = recordReviewShardUsages(input);
    const second = recordReviewShardUsages(input);
    expect(first.recorded).toBe(1);
    expect(second.recorded).toBe(0);
    expect(second.total.inputTokens).toBe(0);
    expect(usageEvents).toHaveLength(1);
    expect(turnUsages).toHaveLength(1);
    expect(costGateTurns).toHaveLength(1);
  });
});
