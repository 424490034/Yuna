/**
 * summaryQualityCore — 压缩摘要质量评审纯核心（洋葱圈 Core 层）
 * ：对 L2 压缩摘要草稿计算 source/draft 词数、token 估算与压缩比，
 * 评审通过才允许写入跨轮摘要缓存——低质量草稿（空草稿/未有效压缩/反向膨胀）
 * 不进入对话历史，下一轮重走正常压缩路径。
 * 度量口径（words/tokens/ratio）与「先评审再生效」为本仓库统一的压缩质量协议。
 */

import { estimateTextTokens } from './chatContextCore';

/** 摘要质量度量 */
export interface SummaryQualityMetrics {
  /** 源内容词数 */
  sourceWords: number;
  /** 草稿词数 */
  draftWords: number;
  /** 源内容 token 估算 */
  sourceTokens: number;
  /** 草稿 token 估算 */
  draftTokens: number;
  /** 压缩比 = (源 − 草稿) / 源；负值即反向膨胀 */
  ratio: number;
}

/** 评审结论 */
export type SummaryQualityVerdict = 'approved' | 'rejected';

/** 评审结果（rejected 时 reasons 非空） */
export interface SummaryQualityReview {
  verdict: SummaryQualityVerdict;
  reasons: string[];
  metrics: SummaryQualityMetrics;
}

/**
 * 摘要相对源至少要省下的 token 比例（低于即视为未有效压缩，不值得持久化）。
 * 覆盖正则量：ratio < 0（草稿比源还长）与轻度压缩一并拒绝。
 */
export const SUMMARY_MIN_COMPRESSION_RATIO = 0.1;

/** 词数统计（防空串 split 陷阱："".split(/\s+/).length === 1） */
export function countWords(text: string): number {
  const trimmed = text.trim();
  return trimmed.length === 0 ? 0 : trimmed.split(/\s+/).length;
}

/** 计算源与草稿的压缩度量（token 用统一估算器，两侧同口径） */
export function computeSummaryQualityMetrics(
  source: string,
  draft: string,
): SummaryQualityMetrics {
  const sourceTokens = estimateTextTokens(source);
  const draftTokens = estimateTextTokens(draft);
  const ratio =
    sourceTokens === 0 ? 0 : (sourceTokens - draftTokens) / sourceTokens;
  return {
    sourceWords: countWords(source),
    draftWords: countWords(draft),
    sourceTokens,
    draftTokens,
    ratio,
  };
}

/**
 * 评审摘要草稿：空草稿 / 压缩比低于下限（含反向膨胀）拒绝，其余放行。
 * @param minRatio 最低压缩比（缺省 SUMMARY_MIN_COMPRESSION_RATIO；
 *   delta 增量合并场景传 0——旧摘要已压缩过，只需拒绝「越合越长」的膨胀）
 */
export function reviewSummaryDraft(
  source: string,
  draft: string,
  minRatio: number = SUMMARY_MIN_COMPRESSION_RATIO,
): SummaryQualityReview {
  const trimmed = draft.trim();
  const metrics = computeSummaryQualityMetrics(source, trimmed);
  if (trimmed.length === 0) {
    return {
      verdict: 'rejected',
      reasons: ['摘要草稿为空'],
      metrics,
    };
  }
  if (metrics.ratio < minRatio) {
    return {
      verdict: 'rejected',
      reasons: [
        `压缩比不足（${(metrics.ratio * 100).toFixed(1)}% < ${(minRatio * 100).toFixed(0)}%），摘要未有效缩减源内容`,
      ],
      metrics,
    };
  }
  return { verdict: 'approved', reasons: [], metrics };
}
