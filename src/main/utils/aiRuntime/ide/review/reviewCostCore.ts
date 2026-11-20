/**
 * reviewCostCore — 审查子代理成本归集纯核心（无 IO）
 *
 * 口径：
 * - 审查分片作为子代理叶子节点计入父会话成本；
 * - 根节点与其顾问节点在父会话侧单独记账，不进入树汇总，避免重复计数；
 * - 同一 usageKey 重复上报只计一次（重试/补账不叠加）。
 */

import type { LanguageModelUsage } from 'ai';

import { extractStepUsage } from '../../core/usageObserver';

/** 审查用量（输入/输出与缓存读写） */
export interface ReviewShardUsage {
  /** 输入 token */
  inputTokens: number;
  /** 输出 token */
  outputTokens: number;
  /** 缓存读取 token */
  cacheReadTokens: number;
  /** 缓存写入 token */
  cacheWriteTokens: number;
}

/** 成本树节点类别 */
export type ReviewCostNodeKind = 'main' | 'advisor' | 'review-shard';

/** 成本树节点 */
export interface ReviewCostNode {
  /** 节点标识 */
  nodeId: string;
  /** 节点类别 */
  kind: ReviewCostNodeKind;
  /** 父节点标识（根节点缺省） */
  parentId?: string;
  /** 用量去重键 */
  usageKey: string;
  /** 模型标识 */
  modelId: string;
  /** 节点用量 */
  usage: ReviewShardUsage;
}

/** 成本树汇总结果 */
export interface ReviewCostTreeSummary {
  /** 实际计入的分片节点（已去重） */
  nodes: ReviewCostNode[];
  /** 分片用量合计 */
  total: ReviewShardUsage;
  /** 重复上报被跳过的节点数 */
  duplicateCount: number;
}

/** 零用量常量 */
const ZERO_USAGE: ReviewShardUsage = {
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
};

/** 数值归一（非有限/负数归 0） */
function safeToken(value: unknown): number {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : 0;
}

/** 构造审查分片用量去重键 */
export function buildReviewShardUsageKey(input: {
  threadId: string;
  reviewId: string;
  shardIndex: number;
}): string {
  return `review:${input.threadId}:${input.reviewId}:shard-${input.shardIndex}`;
}

/** 构造审查分片节点标识 */
export function buildReviewShardNodeId(reviewId: string, shardIndex: number): string {
  return `review:${reviewId}:shard-${shardIndex}`;
}

/** 归一用量：零用量返回 null（不入账） */
export function normalizeReviewShardUsage(
  usage: Partial<ReviewShardUsage> | undefined,
): ReviewShardUsage | null {
  if (!usage) {
    return null;
  }
  const normalized: ReviewShardUsage = {
    inputTokens: safeToken(usage.inputTokens),
    outputTokens: safeToken(usage.outputTokens),
    cacheReadTokens: safeToken(usage.cacheReadTokens),
    cacheWriteTokens: safeToken(usage.cacheWriteTokens),
  };
  if (
    normalized.inputTokens === 0 &&
    normalized.outputTokens === 0 &&
    normalized.cacheReadTokens === 0 &&
    normalized.cacheWriteTokens === 0
  ) {
    return null;
  }
  return normalized;
}

/** 从模型用量提取审查分片用量（字段差异由统一用量提取器归一） */
export function extractReviewShardUsage(
  usage: LanguageModelUsage | undefined,
): ReviewShardUsage | null {
  if (!usage) {
    return null;
  }
  const extracted = extractStepUsage({ usage });
  if (!extracted) {
    return null;
  }
  return normalizeReviewShardUsage({
    inputTokens: extracted.inputTokens,
    outputTokens: extracted.outputTokens,
    cacheReadTokens: extracted.cachedTokens,
    cacheWriteTokens: extracted.cachedWriteTokens,
  });
}

/** 累加一笔用量（返回新对象，不改入参） */
function addUsage(left: ReviewShardUsage, right: ReviewShardUsage): ReviewShardUsage {
  return {
    inputTokens: left.inputTokens + right.inputTokens,
    outputTokens: left.outputTokens + right.outputTokens,
    cacheReadTokens: left.cacheReadTokens + right.cacheReadTokens,
    cacheWriteTokens: left.cacheWriteTokens + right.cacheWriteTokens,
  };
}

/**
 * 汇总审查成本树：跳过根与根顾问节点，只累计审查分片并按键去重。
 * @param nodes 成本树节点
 * @returns 计入节点、用量合计与重复计数
 */
export function sumReviewCostTree(nodes: readonly ReviewCostNode[]): ReviewCostTreeSummary {
  const mainIds = new Set<string>();
  for (const node of nodes) {
    if (node.kind === 'main') {
      mainIds.add(node.nodeId);
    }
  }
  const seenUsageKeys = new Set<string>();
  const included: ReviewCostNode[] = [];
  let total = ZERO_USAGE;
  let duplicateCount = 0;
  for (const node of nodes) {
    // info 根与根顾问在父会话侧单独记账，不进入树成本
    if (node.kind === 'main') {
      continue;
    }
    if (node.kind === 'advisor' && mainIds.has(node.parentId ?? '')) {
      continue;
    }
    if (node.kind !== 'review-shard') {
      continue;
    }
    if (!node.usageKey || seenUsageKeys.has(node.usageKey)) {
      duplicateCount += 1;
      continue;
    }
    seenUsageKeys.add(node.usageKey);
    included.push(node);
    total = addUsage(total, node.usage);
  }
  return { nodes: included, total, duplicateCount };
}
