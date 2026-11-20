/**
 * thresholdCompactionGateCore — 阈值压缩统一预闸核心。
 *
 * 三个抑制条件（自动路径生效，手动/显式请求豁免）：
 * 1. 固定上下文（system prompt + 工具定义）超出恢复带：任何阈值压缩都无法落到恢复带内，
 *    再跑只会每轮重写历史，故跳过并阻断自动续跑。
 * 2. 小窗压缩冷却期内：压缩刚完成、残余仍高时立即再评估会形成连环压缩，跳过本轮但不阻断续跑。
 * 3. 上轮压缩后残余仍不低于阈值：同一份上下文无法再降，跳过本轮但不阻断续跑；
 *    该抑制只消费一轮（命中后清除残余记录），下一轮重新允许尝试压缩，
 *    避免一次无进展把线程的自动阈值压缩永久关闭。
 */

import { COMPACTION_RECOVERY_BAND } from './chatContextCore';

/** 预闸跳过原因 */
export type ThresholdCompactionGateReason =
  | 'fixed-context-dead-end'
  | 'small-window-cooldown'
  | 'last-pass-no-progress';

/** 预闸判定入参 */
export interface ThresholdCompactionGateInput {
  /** 固定上下文 token 估算（system prompt + 工具定义） */
  fixedContextTokens: number;
  /** 阈值压缩阈值（token；非正或未知表示不判定） */
  thresholdTokens: number;
  /**
   * 当前上下文 token 估算（含固定上下文；未超过阈值时无需压缩，直接放行）：
   * 预闸只抑制「本应触发的阈值压缩」，不能把未超限会话误判为死路。
   */
  currentContextTokens?: number;
  /** 上轮压缩后的残余 token 估算（无记录省略） */
  lastCompactionTokensAfter?: number;
  /** 小窗压缩冷却判定结论（调用方按窗口档位与最近压缩时刻计算；true=冷却期内抑制） */
  smallWindowCooldown?: boolean;
  /** 手动命令或显式请求豁免 */
  exempt?: boolean;
}

/** 预闸判定结论 */
export interface ThresholdCompactionGateDecision {
  /** 允许压缩或跳过 */
  action: 'allow' | 'skip';
  /** 跳过原因（action=skip 时必有） */
  reason?: ThresholdCompactionGateReason;
  /** 是否阻断自动续跑（固定上下文死路阻断；小窗冷却/上轮未降仅跳过本轮） */
  blockAutoContinue: boolean;
  /** 恢复带阈值（token；阈值未知时为 0） */
  recoveryBandTokens: number;
}

/**
 * 阈值压缩预闸判定（纯函数）：
 * 固定上下文死路优先于小窗冷却，小窗冷却优先于上轮未降判定；都不命中时放行。
 * 小窗冷却必须先于上轮未降：上轮未降命中会消费残余记录，冷却期内若先消费，
 * 下一次评估就失去抑制依据并再次压缩，恰好复现连环压缩。
 */
export function evaluateThresholdCompactionGate(
  input: ThresholdCompactionGateInput,
): ThresholdCompactionGateDecision {
  // info 阈值归一：非有限或非正按 0 处理（不参与判定）
  const threshold =
    Number.isFinite(input.thresholdTokens) && input.thresholdTokens > 0
      ? Math.floor(input.thresholdTokens)
      : 0;
  // info 恢复带阈值：残余须降到该值以内才算腾出空间
  const recoveryBandTokens = Math.floor(threshold * COMPACTION_RECOVERY_BAND);
  // info 放行结论统一构造，避免各分支字段漂移
  const allow: ThresholdCompactionGateDecision = {
    action: 'allow',
    blockAutoContinue: false,
    recoveryBandTokens,
  };
  if (input.exempt === true || threshold <= 0) {
    return allow;
  }
  // info 未超阈值时本就不会触发阈值压缩，预闸不得误判
  const currentContextTokens = input.currentContextTokens;
  // info 当前上下文未超阈值：直接放行
  if (
    typeof currentContextTokens === 'number' &&
    Number.isFinite(currentContextTokens) &&
    currentContextTokens <= threshold
  ) {
    return allow;
  }
  // info 固定上下文归一：非有限或非正按 0 处理
  const fixedContextTokens =
    Number.isFinite(input.fixedContextTokens) && input.fixedContextTokens > 0
      ? input.fixedContextTokens
      : 0;
  if (fixedContextTokens > recoveryBandTokens) {
    return {
      action: 'skip',
      reason: 'fixed-context-dead-end',
      blockAutoContinue: true,
      recoveryBandTokens,
    };
  }
  // info 小窗冷却：压缩刚完成后的重复评估直接跳过，避免低阈值小窗连环压缩
  if (input.smallWindowCooldown === true) {
    return {
      action: 'skip',
      reason: 'small-window-cooldown',
      blockAutoContinue: false,
      recoveryBandTokens,
    };
  }
  // info 上轮压缩残余：不低于阈值说明同一份上下文已无法再降
  const lastTokensAfter = input.lastCompactionTokensAfter;
  if (
    typeof lastTokensAfter === 'number' &&
    Number.isFinite(lastTokensAfter) &&
    lastTokensAfter >= threshold
  ) {
    return {
      action: 'skip',
      reason: 'last-pass-no-progress',
      blockAutoContinue: false,
      recoveryBandTokens,
    };
  }
  return allow;
}

/**
 * 阈值压缩预闸判定 + 上轮未降一次性消费：
 * 命中 `last-pass-no-progress` 时调用方注入的消费回调（清除残余记录），
 * 使同一线程下一轮恢复允许压缩；固定上下文死路与放行路径不消费。
 * @param input 预闸判定入参
 * @param consumeLastPassProgress 命中上轮未降时的消费回调（线程维度清除残余记录）
 * @returns 预闸判定结论
 */
export function evaluateThresholdCompactionGateAndConsume(
  input: ThresholdCompactionGateInput,
  consumeLastPassProgress?: () => void,
): ThresholdCompactionGateDecision {
  const decision = evaluateThresholdCompactionGate(input);
  if (decision.action === 'skip' && decision.reason === 'last-pass-no-progress') {
    consumeLastPassProgress?.();
  }
  return decision;
}
