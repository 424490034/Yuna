/**
 * reviewCostCore 单测 — 审查分片用量归一、树节点去重与父会话归集键
 */

import type { LanguageModelUsage } from 'ai';

import {
  buildReviewShardNodeId,
  buildReviewShardUsageKey,
  extractReviewShardUsage,
  normalizeReviewShardUsage,
  sumReviewCostTree,
  type ReviewCostNode,
} from '../reviewCostCore';

/** 构造审查成本树节点 */
function makeNode(overrides: Partial<ReviewCostNode> & Pick<ReviewCostNode, 'nodeId' | 'kind' | 'usageKey'>): ReviewCostNode {
  return {
    modelId: 'review-model',
    usage: { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 },
    ...overrides,
  };
}

describe('reviewCostCore — 用量归一', () => {
  it('从模型用量提取输入/输出与缓存读写，零用量返回 null', () => {
    const usage = extractReviewShardUsage({
      inputTokens: 12,
      outputTokens: 3,
      inputTokenDetails: { noCacheTokens: undefined, cacheReadTokens: 4, cacheWriteTokens: 2 },
    } as unknown as LanguageModelUsage);
    expect(usage).toEqual({
      inputTokens: 12,
      outputTokens: 3,
      cacheReadTokens: 4,
      cacheWriteTokens: 2,
    });
    expect(extractReviewShardUsage({ inputTokens: 0, outputTokens: 0 } as unknown as LanguageModelUsage)).toBeNull();
    expect(normalizeReviewShardUsage(undefined)).toBeNull();
  });
});

describe('reviewCostCore — 归集键', () => {
  it('同一审查分片键稳定，不同分片与审查批次互不相同', () => {
    const first = buildReviewShardUsageKey({ threadId: 't1', reviewId: 'r1', shardIndex: 0 });
    const repeated = buildReviewShardUsageKey({ threadId: 't1', reviewId: 'r1', shardIndex: 0 });
    const otherShard = buildReviewShardUsageKey({ threadId: 't1', reviewId: 'r1', shardIndex: 1 });
    const otherReview = buildReviewShardUsageKey({ threadId: 't1', reviewId: 'r2', shardIndex: 0 });
    expect(first).toBe(repeated);
    expect(first).not.toBe(otherShard);
    expect(first).not.toBe(otherReview);
    expect(buildReviewShardNodeId('r1', 2)).toBe('review:r1:shard-2');
  });
});

describe('reviewCostCore — 树节点不重复计数', () => {
  it('跳过根与根顾问，只累计审查分片并按 usageKey 去重', () => {
    const nodes: ReviewCostNode[] = [
      makeNode({
        nodeId: 'root',
        kind: 'main',
        usageKey: 'main:root',
        usage: { inputTokens: 9, outputTokens: 9, cacheReadTokens: 9, cacheWriteTokens: 9 },
      }),
      makeNode({
        nodeId: 'root/advisor',
        kind: 'advisor',
        parentId: 'root',
        usageKey: 'advisor:root',
        usage: { inputTokens: 7, outputTokens: 7, cacheReadTokens: 0, cacheWriteTokens: 0 },
      }),
      makeNode({
        nodeId: 'review:r1:shard-0',
        kind: 'review-shard',
        parentId: 'root',
        usageKey: 'review:t1:r1:shard-0',
        usage: { inputTokens: 2, outputTokens: 1, cacheReadTokens: 1, cacheWriteTokens: 0 },
      }),
      makeNode({
        nodeId: 'review:r1:shard-1',
        kind: 'review-shard',
        parentId: 'root',
        usageKey: 'review:t1:r1:shard-1',
        usage: { inputTokens: 3, outputTokens: 2, cacheReadTokens: 0, cacheWriteTokens: 1 },
      }),
      // info 同一分片重复上报：树汇总只计一次
      makeNode({
        nodeId: 'review:r1:shard-0',
        kind: 'review-shard',
        parentId: 'root',
        usageKey: 'review:t1:r1:shard-0',
        usage: { inputTokens: 2, outputTokens: 1, cacheReadTokens: 1, cacheWriteTokens: 0 },
      }),
    ];
    const summary = sumReviewCostTree(nodes);
    expect(summary.nodes.map((node) => node.nodeId)).toEqual([
      'review:r1:shard-0',
      'review:r1:shard-1',
    ]);
    expect(summary.total).toEqual({
      inputTokens: 5,
      outputTokens: 3,
      cacheReadTokens: 1,
      cacheWriteTokens: 1,
    });
    expect(summary.duplicateCount).toBe(1);
  });
});
