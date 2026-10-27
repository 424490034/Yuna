/**
 * step 预算增量重算（派生视图变化后的区段级重估）
 *
 * 口径：
 * - 基线是 prepareStep 对发送前消息数组的整段估算（`estimateHistoryTokens`）；
 * - 轮内压缩 / 裁剪改变派生视图后，只对**被替换区段**重估差值并校正基线，
 *   不做全量历史重估（性能红线：失效粒度到区段）；
 * - 估算统一走 `estimateHistoryTokens` 门面（与基线同源；文本段复用
 *   tokenizerEstimateCache 指纹缓存，占位文本跨 step 命中缓存）。
 */
import type { ModelMessage } from 'ai';
import { estimateHistoryTokens, type TokenEstimateContext } from '../chatContextCore';

/** 估算投影项（与 step 基线估算同口径的 role + 文本） */
export interface StepEstimateItem {
  /** 角色 */
  role: string;
  /** 文本正文（结构化正文序列化后的稳定文本） */
  content: string;
}

/** 区段替换重估入参 */
export interface SegmentReplaceReestimateInput {
  /** 派生变更前的估算基线（token） */
  baselineTokens: number;
  /** 被替换区段（投影项，估算后从基线扣减） */
  removed: readonly StepEstimateItem[];
  /** 替换后区段（投影项，估算后加回） */
  replacements: readonly StepEstimateItem[];
  /** 计量上下文（与基线估算同源；缺省走字符级启发式） */
  context?: TokenEstimateContext;
}

/** 裁剪视图重估入参 */
export interface TrimmedViewReestimateInput {
  /** 裁剪前消息数组（与基线估算同源输入） */
  before: readonly ModelMessage[];
  /** 裁剪后消息数组（copy-on-write：未变消息共享引用） */
  after: readonly ModelMessage[];
  /** 裁剪前的估算基线（token） */
  baselineTokens: number;
  /** 计量上下文（与基线估算同源） */
  context?: TokenEstimateContext;
}

/**
 * 消息 → 估算投影（与 prepareStep 基线估算同口径）
 *
 * 字符串正文直取；结构化正文 JSON 序列化为稳定文本。
 *
 * @param message 消息
 * @returns 估算投影项
 */
export function projectStepEstimateItem(message: ModelMessage): StepEstimateItem {
  return {
    role: message.role,
    content:
      typeof message.content === 'string' ? message.content : JSON.stringify(message.content ?? ''),
  };
}

/**
 * 区段替换后的增量重估
 *
 * 结果 = 基线 − 被弃区段估算 + 替换区段估算（下限 0）。
 * 仅估算两个小区段，不做全量历史重估。
 *
 * @param input 重估入参
 * @returns 重估后的 token 数
 */
export function reestimateAfterSegmentReplace(input: SegmentReplaceReestimateInput): number {
  const removedTokens = estimateHistoryTokens([...input.removed], input.context);
  const replacementTokens = estimateHistoryTokens([...input.replacements], input.context);
  return Math.max(0, input.baselineTokens - removedTokens + replacementTokens);
}

/**
 * 裁剪后的增量重估（copy-on-write 身份对比）
 *
 * 裁剪器按 copy-on-write 产出消息数组：未裁剪消息与输入共享引用，
 * 逐下标身份对比即可定位被替换区段，仅对这些下标做前后估算差值。
 *
 * @param input 重估入参
 * @returns 重估后的 token 数（下限 0）
 */
export function reestimateAfterTrimmedView(input: TrimmedViewReestimateInput): number {
  let delta = 0;
  const length = Math.min(input.before.length, input.after.length);
  for (let index = 0; index < length; index += 1) {
    const previous = input.before[index];
    const current = input.after[index];
    // info 未变消息共享引用：跳过（不重估，保证增量粒度只落在被替换区段）
    if (previous === current) {
      continue;
    }
    delta +=
      estimateHistoryTokens([projectStepEstimateItem(current)], input.context) -
      estimateHistoryTokens([projectStepEstimateItem(previous)], input.context);
  }
  return Math.max(0, input.baselineTokens + delta);
}
