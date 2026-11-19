/**
 * reviewCostService — 审查分片用量写入父会话
 *
 * 口径：
 * - 每个审查分片按父线程 + 审查批次 + 分片序号生成稳定 usageKey；
 * - 同一 usageKey 跨调用只入账一次（重试/补账不叠加）；
 * - 同时写入用量事件、运行时成本归因与成本闸累计器，保证三路口径一致。
 */

import { createUsageLedger, type UsageLedger } from '../chat/usageLedgerCore';
import {
  buildReviewShardNodeId,
  buildReviewShardUsageKey,
  normalizeReviewShardUsage,
  sumReviewCostTree,
  type ReviewCostNode,
  type ReviewShardUsage,
} from './reviewCostCore';

/** 审查分片用量上报 */
export interface ReviewShardUsageReport {
  /** 分片序号（同一审查批次内稳定） */
  shardIndex: number;
  /** 审查模型标识 */
  modelId: string;
  /** 运行时 provider 标识 */
  providerId?: string;
  /** 分片用量 */
  usage: Partial<ReviewShardUsage> | undefined;
}

/** 用量事件草稿 */
export interface ReviewUsageEventDraft {
  /** 发生时刻（毫秒） */
  at: number;
  /** 模型标识 */
  modelId: string;
  /** provider 标识 */
  providerId?: string;
  /** 父会话线程 */
  threadId: string;
  /** 用途（审查分片按子代理轮归集） */
  purpose: 'subagent';
  /** 用量去重键 */
  usageKey: string;
  /** 输入 token */
  input: number;
  /** 输出 token */
  output: number;
  /** 缓存读取 token */
  cacheRead: number;
  /** 缓存写入 token */
  cacheWrite: number;
}

/** 运行时成本归因草稿 */
export interface ReviewTurnUsageDraft {
  /** 模型标识 */
  modelId: string;
  /** 父会话线程 */
  threadId: string;
  /** 用量 */
  usage: ReviewShardUsage;
  /** 用途 */
  purpose: 'subagent';
  /** 用量去重键 */
  usageKey: string;
}

/** 成本闸轮末收口草稿 */
export interface ReviewCostGateTurnDraft {
  /** 模型标识 */
  modelId: string;
  /** 用量 */
  usage: ReviewShardUsage;
  /** 用量去重键 */
  usageKey: string;
  /** 入账时刻（毫秒） */
  nowMs: number;
}

/** 入账出口（测试可替换） */
export interface ReviewCostSinks {
  /** 写入用量事件 */
  recordUsageEvent: (event: ReviewUsageEventDraft) => void;
  /** 写入运行时成本归因 */
  recordTurnUsage: (input: ReviewTurnUsageDraft) => void;
  /** 写入成本闸累计器（可选） */
  recordCostGateTurn?: (input: ReviewCostGateTurnDraft) => void;
  /** 当前时刻（缺省系统时钟） */
  now?: () => number;
  /** 去重账本（缺省进程级单例） */
  ledger?: UsageLedger;
}

/** 分片用量入账结论 */
export interface ReviewCostRecordResult {
  /** 本次实际入账分片数 */
  recorded: number;
  /** 零用量或已入账而跳过的分片数 */
  skipped: number;
  /** 本次实际入账用量合计 */
  total: ReviewShardUsage;
}

/** 进程级去重账本（同一分片跨调用只入账一次） */
const defaultReviewCostLedger = createUsageLedger();

/** 零用量常量 */
const ZERO_USAGE: ReviewShardUsage = {
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
};

/** 累加用量 */
function addUsage(left: ReviewShardUsage, right: ReviewShardUsage): ReviewShardUsage {
  return {
    inputTokens: left.inputTokens + right.inputTokens,
    outputTokens: left.outputTokens + right.outputTokens,
    cacheReadTokens: left.cacheReadTokens + right.cacheReadTokens,
    cacheWriteTokens: left.cacheWriteTokens + right.cacheWriteTokens,
  };
}

/**
 * 把审查分片用量写入父会话。
 * @param input 父线程 / 审查批次 / 分片用量 / 入账出口
 * @returns 入账与跳过计数及实际入账合计
 */
export function recordReviewShardUsages(input: {
  threadId: string;
  reviewId: string;
  shards: readonly ReviewShardUsageReport[];
  sinks: ReviewCostSinks;
}): ReviewCostRecordResult {
  const now = input.sinks.now ?? Date.now;
  const ledger = input.sinks.ledger ?? defaultReviewCostLedger;
  const shardByKey = new Map<string, ReviewShardUsageReport>();
  const nodes: ReviewCostNode[] = [];
  let skipped = 0;
  for (const shard of input.shards) {
    const usage = normalizeReviewShardUsage(shard.usage);
    if (!usage) {
      skipped += 1;
      continue;
    }
    const usageKey = buildReviewShardUsageKey({
      threadId: input.threadId,
      reviewId: input.reviewId,
      shardIndex: shard.shardIndex,
    });
    shardByKey.set(usageKey, shard);
    nodes.push({
      nodeId: buildReviewShardNodeId(input.reviewId, shard.shardIndex),
      kind: 'review-shard',
      usageKey,
      modelId: shard.modelId,
      usage,
    });
  }
  // info 树汇总先去重，再做跨调用账本判定：根/顾问节点不进入分片成本
  const summary = sumReviewCostTree(nodes);
  let recorded = 0;
  let total = ZERO_USAGE;
  for (const node of summary.nodes) {
    if (!ledger.claim(node.usageKey)) {
      skipped += 1;
      continue;
    }
    const shard = shardByKey.get(node.usageKey);
    if (!shard) {
      skipped += 1;
      continue;
    }
    const at = now();
    input.sinks.recordUsageEvent({
      at,
      modelId: node.modelId,
      ...(shard.providerId ? { providerId: shard.providerId } : {}),
      threadId: input.threadId,
      purpose: 'subagent',
      usageKey: node.usageKey,
      input: node.usage.inputTokens,
      output: node.usage.outputTokens,
      cacheRead: node.usage.cacheReadTokens,
      cacheWrite: node.usage.cacheWriteTokens,
    });
    input.sinks.recordTurnUsage({
      modelId: node.modelId,
      threadId: input.threadId,
      usage: node.usage,
      purpose: 'subagent',
      usageKey: node.usageKey,
    });
    input.sinks.recordCostGateTurn?.({
      modelId: node.modelId,
      usage: node.usage,
      usageKey: node.usageKey,
      nowMs: at,
    });
    recorded += 1;
    total = addUsage(total, node.usage);
  }
  return { recorded, skipped, total };
}
