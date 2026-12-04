// info 上下文占用分级语义：百分比与绝对 token 双阈值取或，环形表与底栏用量条共用
// info 仅决定展示等级，不参与压缩阈值计算；压缩刻度仍由计量环上限单独提供

/** info 上下文占用等级 */
export type ContextLevel = 'normal' | 'warning' | 'danger';

/** info 上下文分级阈值 */
export interface ContextLevelThresholds {
  /** info 警告百分比阈值 */
  warningPercent: number;
  /** info 危险百分比阈值 */
  dangerPercent: number;
  /** info 警告绝对 token 阈值 */
  warningTokens: number;
  /** info 危险绝对 token 阈值 */
  dangerTokens: number;
}

/** info 默认阈值：70% 警告 / 90% 危险；绝对 token 兜底 270K 警告 / 500K 危险 */
export const CONTEXT_LEVEL_THRESHOLDS: Readonly<ContextLevelThresholds> = {
  warningPercent: 70,
  dangerPercent: 90,
  warningTokens: 270_000,
  dangerTokens: 500_000,
};

/** info 上下文分级入参 */
export interface ContextLevelInput {
  /** info 已用 token */
  used: number;
  /** info 百分比分母（窗口或压缩阈值）；缺失/非法时仅按绝对 token 判定 */
  limit?: number | null;
  /** info 自定义阈值（缺省用默认口径） */
  thresholds?: ContextLevelThresholds;
}

/**
 * info 计算上下文占用等级（百分比或绝对 token 任一越线即升级）：
 * info 危险优先于警告；分母缺失时退化为仅绝对 token 判定。
 */
export function resolveContextLevel(input: ContextLevelInput): ContextLevel {
  const thresholds = input.thresholds ?? CONTEXT_LEVEL_THRESHOLDS;
  // info 负值与非有限值按 0 处理，避免误判
  const used = Number.isFinite(input.used) && input.used > 0 ? input.used : 0;
  const limit = input.limit;
  // info 分母非法时百分比视为 0，仅保留绝对 token 语义
  const percent =
    typeof limit === 'number' && Number.isFinite(limit) && limit > 0 ? (used / limit) * 100 : 0;
  if (percent >= thresholds.dangerPercent || used >= thresholds.dangerTokens) {
    return 'danger';
  }
  if (percent >= thresholds.warningPercent || used >= thresholds.warningTokens) {
    return 'warning';
  }
  return 'normal';
}
