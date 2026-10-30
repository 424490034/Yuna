/**
 * speculationLeadCore — 投机压缩 lead 派生纯核心（洋葱圈 Core 层）
 *
 * 职责：投机压缩预生成起点由压缩阈值派生（阈值 × 比例，floor/cap 钳制），
 * 替代固定比例起点——固定比例在大窗口上投机过早（预生成结果过期作废）、
 * 小窗口上投机过晚（来不及隐藏摘要延迟）；lead 带随阈值缩放，
 * floor 保证极小阈值仍有可用投机带，cap 约束快照后追加历史的规模上限。
 */

/** lead 占压缩阈值的比例 */
export const SPECULATION_LEAD_FRACTION = 0.125;

/** lead 下限（token）：极小阈值的投机带兜底 */
export const SPECULATION_LEAD_MIN_TOKENS = 8_192;

/** lead 上限（token）：约束预生成快照之后追加历史的规模上限 */
export const SPECULATION_LEAD_MAX_TOKENS = 32_000;

/** 派生投机 lead（token）：clamp(floor(阈值 × 比例), 下限, 上限) */
export function resolveSpeculationLeadTokens(thresholdTokens: number): number {
  return Math.min(
    SPECULATION_LEAD_MAX_TOKENS,
    Math.max(
      SPECULATION_LEAD_MIN_TOKENS,
      Math.floor(thresholdTokens * SPECULATION_LEAD_FRACTION),
    ),
  );
}

/** 投机压缩就绪判定：阈值与用量均为正、且用量进入投机带 [阈值 − lead, ∞) 即就绪 */
export function isSpeculationArmed(usedTokens: number, thresholdTokens: number): boolean {
  if (!(thresholdTokens > 0) || !(usedTokens > 0)) {
    return false;
  }
  return usedTokens >= thresholdTokens - resolveSpeculationLeadTokens(thresholdTokens);
}
