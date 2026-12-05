// info 上下文占用分级语义：百分比档与 token 绝对档并行判定，取更早越线者的等级
// info 仅决定展示等级与配色，不参与压缩阈值计算；压缩刻度仍由计量环上限单独提供

/** info 上下文占用等级 */
export type ContextLevel = 'normal' | 'warning' | 'danger';

/** info 等级来源：百分比档、token 绝对档，或未触发（normal） */
export type ContextLevelReason = 'percent' | 'tokens' | 'none';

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

/** info 上下文分级结果 */
export interface ContextLevelDetail {
  /** info 展示等级 */
  level: ContextLevel;
  /** info 触发等级的来源（先到者）；normal 为 none */
  reason: ContextLevelReason;
  /** info 已用占比（分母无效时为 null） */
  percent: number | null;
}

/** info 两档同时越线时，取更早到达的一档作为归因 */
function pickEarlierReason(
  percentHit: boolean,
  tokensHit: boolean,
  percentEarlier: boolean,
): ContextLevelReason {
  // info 两档都命中时按越线先后归因，否则直接取命中档
  if (percentHit && tokensHit) {
    return percentEarlier ? 'percent' : 'tokens';
  }
  return percentHit ? 'percent' : 'tokens';
}

/**
 * info 计算上下文占用等级与来源：
 * info 危险优先于警告；同档内按「先到者」归因；分母缺失时退化为仅绝对 token 判定。
 */
export function resolveContextLevelDetail(input: ContextLevelInput): ContextLevelDetail {
  const thresholds = input.thresholds ?? CONTEXT_LEVEL_THRESHOLDS;
  // info 负值与非有限值按 0 处理，避免误判
  const used = Number.isFinite(input.used) && input.used > 0 ? input.used : 0;
  const limit = input.limit;
  // info 分母非法时百分比不可用，仅保留绝对 token 语义
  const safeLimit =
    typeof limit === 'number' && Number.isFinite(limit) && limit > 0 ? limit : null;
  const percent = safeLimit !== null ? (used / safeLimit) * 100 : null;
  // info 百分比档越线所需的已用 token；分母无效时视为不可达
  const warningPercentAt =
    safeLimit !== null ? (thresholds.warningPercent / 100) * safeLimit : Number.POSITIVE_INFINITY;
  const dangerPercentAt =
    safeLimit !== null ? (thresholds.dangerPercent / 100) * safeLimit : Number.POSITIVE_INFINITY;

  const percentDangerHit = percent !== null && percent >= thresholds.dangerPercent;
  const tokenDangerHit = used >= thresholds.dangerTokens;
  // info 危险优先
  if (percentDangerHit || tokenDangerHit) {
    return {
      level: 'danger',
      reason: pickEarlierReason(
        percentDangerHit,
        tokenDangerHit,
        dangerPercentAt <= thresholds.dangerTokens,
      ),
      percent,
    };
  }

  const percentWarningHit = percent !== null && percent >= thresholds.warningPercent;
  const tokenWarningHit = used >= thresholds.warningTokens;
  if (percentWarningHit || tokenWarningHit) {
    return {
      level: 'warning',
      reason: pickEarlierReason(
        percentWarningHit,
        tokenWarningHit,
        warningPercentAt <= thresholds.warningTokens,
      ),
      percent,
    };
  }

  return { level: 'normal', reason: 'none', percent };
}

/** info 仅返回等级（保留旧调用点签名） */
export function resolveContextLevel(input: ContextLevelInput): ContextLevel {
  return resolveContextLevelDetail(input).level;
}
