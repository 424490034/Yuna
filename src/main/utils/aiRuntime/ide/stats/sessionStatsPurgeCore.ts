/**
 * sessionStatsPurgeCore — 会话删除时的统计清理内核（纯函数）
 *
 * 口径：
 * - 用量事件按 threadId 归属；子代理/后台/团队事件按父线程归集，删除会话时一并移除；
 * - 无 threadId 的事件无法判定归属，保持不动；
 * - 被移除事件所在小时标脏，由 rollup 重建从剩余事件还原，避免残留历史行。
 */

import type { IdeUsageEvent } from '../chat/usageStatsService';
import { hourBucketOf } from './usageRollupCore';
import { markRollupHourDirty, type UsageRollupState } from './usageRollupStore';

/** 会话统计清理输入 */
export interface SessionStatsPurgeInput {
  /** 当前全量用量事件 */
  tokenEvents: readonly IdeUsageEvent[];
  /** 当前 rollup 状态 */
  rollupState: UsageRollupState;
  /** 被删除的会话线程 id */
  threadId: string;
}

/** 会话统计清理结果 */
export interface SessionStatsPurgeResult {
  /** 剩余事件 */
  tokenEvents: IdeUsageEvent[];
  /** 标记脏小时后的 rollup 状态 */
  rollupState: UsageRollupState;
  /** 移除事件数 */
  removedEvents: number;
  /** 受影响小时桶（升序去重） */
  affectedHours: number[];
}

/**
 * 移除会话全部用量事件并标记受影响小时为脏。
 * @param input 清理输入
 * @returns 清理结果与新 rollup 状态
 */
export function purgeSessionStats(input: SessionStatsPurgeInput): SessionStatsPurgeResult {
  const threadId = input.threadId.trim();
  if (!threadId) {
    return {
      tokenEvents: [...input.tokenEvents],
      rollupState: input.rollupState,
      removedEvents: 0,
      affectedHours: [],
    };
  }
  /** 剩余事件 */
  const kept: IdeUsageEvent[] = [];
  /** 受影响小时集合 */
  const affected = new Set<number>();
  for (const event of input.tokenEvents) {
    if (event.threadId === threadId) {
      affected.add(hourBucketOf(event.at));
      continue;
    }
    kept.push(event);
  }
  const affectedHours = [...affected].sort((left, right) => left - right);
  if (affectedHours.length === 0) {
    return {
      tokenEvents: kept,
      rollupState: input.rollupState,
      removedEvents: 0,
      affectedHours: [],
    };
  }
  /** 标脏后的 rollup 状态 */
  let rollupState = input.rollupState;
  for (const hour of affectedHours) {
    rollupState = markRollupHourDirty(rollupState, hour);
  }
  return {
    tokenEvents: kept,
    rollupState,
    removedEvents: input.tokenEvents.length - kept.length,
    affectedHours,
  };
}
