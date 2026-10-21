/**
 * contextBandCore — IDE 内置 agent 压缩分档纯核心（洋葱圈 Core 层）
 *
 * 职责：把「历史用量 / 压缩阈值」的占比映射为压缩档位，供主进程压缩侧与
 * 轮内裁剪侧共用同一刻度。阈值本身不在本文件另立公式，统一委托共享模块
 * （主进程压缩侧与渲染层上下文计量条同源），避免出现第二套阈值口径。
 */

import {
  computeCompactTokenLimit,
  computeReserveTokens,
} from '../../../../../shared/ai/ideContextWindow';

/** 分档比例：达到阈值的 85% 进入预算裁剪档 */
export const COMPACT_BAND_BUDGET_RATIO = 0.85;

/** 分档比例：达到阈值的 95% 进入摘要压缩档 */
export const COMPACT_BAND_SUMMARY_RATIO = 0.95;

/** 压缩档位：none=无需动作，budget=预算裁剪（工具结果降级），summary=摘要压缩 */
export type CompactBand = 'none' | 'budget' | 'summary';

/**
 * 解析压缩档位：
 * - 阈值未知（非正数）时保守进入 summary 档（宁可多压一次也不放任超限）；
 * - 用量占比 ≥95% → summary；≥85% → budget；否则 none。
 */
export function resolveCompactBand(usedTokens: number, thresholdTokens: number): CompactBand {
  if (!Number.isFinite(usedTokens) || usedTokens <= 0) {
    return 'none';
  }
  if (!Number.isFinite(thresholdTokens) || thresholdTokens <= 0) {
    return 'summary';
  }
  const ratio = usedTokens / thresholdTokens;
  if (ratio >= COMPACT_BAND_SUMMARY_RATIO) {
    return 'summary';
  }
  if (ratio >= COMPACT_BAND_BUDGET_RATIO) {
    return 'budget';
  }
  return 'none';
}

/** 压缩触发上限（token）：委托共享模块，主进程与渲染层计量条同口径 */
export function resolveCompactThreshold(
  contextWindowTokens: number,
  maxOutputTokens?: number,
  configuredReserveTokens?: number,
): number {
  return computeCompactTokenLimit(contextWindowTokens, maxOutputTokens, configuredReserveTokens);
}

/** 压缩预留 token（token）：委托共享模块，预留 = max(有效窗口 15%, 16384) */
export function resolveCompactReserve(
  effectiveWindowTokens: number,
  configuredReserveTokens?: number,
): number {
  return computeReserveTokens(effectiveWindowTokens, configuredReserveTokens);
}
