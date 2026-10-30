/**
 * contextUsageRuntimeCore — 精确用量运行时纯核心（洋葱圈 Core 层）
 *
 * 职责：以最近一次 usage 回执为锚的上下文用量精确计量。回执的 inputTokens
 * 为 provider 归一化后的请求总量（已含缓存读写部分），叠加锚后新增内容的
 * 本地增量估算即当前用量；无有效回执时回退纯本地估算。另提供用量越界的
 * 压缩评估观测打点，供压缩触发链与计量消费方共用同一刻度。
 */

import {
  STRATEGY_OBSERVE_COMPACTION_EVALUATED,
  type CompactionEvaluatedPayload,
} from '../../core/strategy-events/eventTypes';
import { emitObserve } from '../../core/strategy-events/strategyEventBus';
import type { CompactBand } from './contextBandCore';

/** usage 回执：最近一次请求的 provider 计量拆解（总量口径，已含缓存读写） */
export interface UsageReceipt {
  /** 请求输入侧 token 总量（provider 归一化口径，已含缓存读写字段） */
  inputTokens: number;
  /** 缓存读 token 数（端点未上报时缺省，仅作总量子集字段） */
  cacheReadTokens?: number;
  /** 缓存写 token 数（端点未上报时缺省，仅作总量子集字段） */
  cacheWriteTokens?: number;
}

/** 锚定计量入参 */
export interface AnchoredUsageInput {
  /** 最近一次 usage 回执（缺省/无效时回退纯估算） */
  usage?: UsageReceipt | null;
  /** 锚之后新增内容的本地增量估算（token，负数按 0 处理） */
  deltaTokens: number;
  /** 无锚回退的纯本地估算用量（token） */
  fallbackEstimateTokens: number;
}

/** 锚定计量结果 */
export interface ContextUsageMetering {
  /** 计量口径：anchored=usage 锚定优先生效，estimated=纯本地估算回退 */
  source: 'anchored' | 'estimated';
  /** 当前上下文用量（token） */
  usedTokens: number;
}

/** token 数归一：向下取整并钳到非负（异常入参按 0 处理） */
function normalizeTokens(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.floor(value));
}

/** 回执锚可用性判定：输入侧总量为有限正数才构成有效锚（缓存字段是总量子集，不单独成锚） */
export function isUsableUsageReceipt(
  usage: UsageReceipt | undefined | null,
): usage is UsageReceipt {
  if (!usage) {
    return false;
  }
  return Number.isFinite(usage.inputTokens) && usage.inputTokens > 0;
}

/** 锚基值：回执总量已是请求全量（含缓存读写），仅取总量防止缓存部分重复计数 */
export function resolveUsageAnchorTokens(usage: UsageReceipt): number {
  return normalizeTokens(usage.inputTokens);
}

/**
 * 锚定用量计量：
 * - 有有效回执 → 锚基 + 本地增量（增量下限 0，防异常入参低估）；
 * - 无有效回执 → 回退纯本地估算（与既有估算链同刻度）。
 */
export function meterContextUsage(input: AnchoredUsageInput): ContextUsageMetering {
  if (!isUsableUsageReceipt(input.usage)) {
    return { source: 'estimated', usedTokens: normalizeTokens(input.fallbackEstimateTokens) };
  }
  const delta = normalizeTokens(input.deltaTokens);
  return { source: 'anchored', usedTokens: resolveUsageAnchorTokens(input.usage) + delta };
}

/** 越界观测打点入参 */
export interface UsageBoundaryReportInput {
  /** 当前压缩档位（budget/summary 视为用量越界） */
  band: CompactBand;
  /** 当前上下文用量（token） */
  usedTokens: number;
  /** 压缩触发上限（token；非正数视为未知） */
  thresholdTokens: number;
  /** 计量口径（进入观测原因集合，缺省不计） */
  source?: ContextUsageMetering['source'];
  /** 事件上下文线程标识（缺省不带） */
  threadId?: string;
}

/**
 * 用量越界观测打点：用量达到压缩分档（band ≠ none）即发射压缩评估观测事件
 * （压缩触发评估流，payload 为 token 占比 + 触发标记 + 原因集合）；none 档零开销直返。
 */
export function reportUsageBoundary(input: UsageBoundaryReportInput): void {
  if (input.band === 'none') {
    return;
  }
  // 原因集合：计量口径标记 + 命中档位，供观测订阅方归因
  const reasons: string[] = [];
  if (input.source === 'anchored') {
    reasons.push('usage-anchored');
  }
  reasons.push(`band:${input.band}`);
  // token 占比：阈值未知（非正数）时按饱和值 1 上报（与档位判定的保守口径一致）
  const payload: CompactionEvaluatedPayload = {
    tokenRatio: input.thresholdTokens > 0 ? input.usedTokens / input.thresholdTokens : 1,
    wouldTrigger: true,
    reasons,
  };
  emitObserve(STRATEGY_OBSERVE_COMPACTION_EVALUATED, payload, { threadId: input.threadId });
}
