/**
 * compactTriggerCore — 压缩触发判定纯核心（洋葱圈 Core 层）
 *
 * 职责：判定「当前该在何处触发一次压缩评估」——轮内 step 边界（mid-turn）
 * 或线程空闲（idle）。用量分档复用 contextBandCore 的 85%/95% 口径，
 * 阈值本身仍以共享模块的压缩上限为准。
 */

import { resolveCompactBand } from './contextBandCore';

/** 空闲触发缺省阈值（毫秒）：线程静默超过该时长后视为可做空闲压缩 */
export const DEFAULT_IDLE_COMPACT_MS = 300_000;

/** 触发结论：none=不触发；mid-turn=轮内 step 边界；idle=空闲期 */
export type CompactTriggerAction = 'none' | 'mid-turn' | 'idle';

/** 触发判定入参 */
export interface CompactTriggerInput {
  /** 当前历史估算用量（token） */
  usedTokens: number;
  /** 压缩触发上限（token；非正数视为未知，按超限处理） */
  thresholdTokens: number;
  /** 是否开启轮内触发 */
  midTurnEnabled: boolean;
  /** 当前时刻（毫秒） */
  now: number;
  /** 线程最近活跃时刻（毫秒） */
  lastActiveAt: number;
  /** 空闲阈值（毫秒） */
  idleMs?: number;
}

/**
 * 触发判定：
 * 未达预算档（85% 阈值）→ none；
 * 达档且开启 mid-turn → mid-turn（轮内 step 边界，优先于 idle）；
 * 达档且未开启 mid-turn、已达空闲时长 → idle；
 * 其余 → none。
 */
export function resolveCompactTrigger(input: CompactTriggerInput): CompactTriggerAction {
  const band = resolveCompactBand(input.usedTokens, input.thresholdTokens);
  if (band === 'none') {
    return 'none';
  }
  if (input.midTurnEnabled) {
    return 'mid-turn';
  }
  const idleMs = input.idleMs ?? DEFAULT_IDLE_COMPACT_MS;
  if (input.now - input.lastActiveAt >= idleMs) {
    return 'idle';
  }
  return 'none';
}
