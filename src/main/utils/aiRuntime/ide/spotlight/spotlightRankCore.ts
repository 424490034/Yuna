/**
 * Spotlight 本地辅助排序核心：策略判定、候选截断、打分调用与稳定排序。
 * 不联网、不调用模型、不做外部评分；可由后续工具或界面直接调用。
 */

import { resolveSpotlightPolicy } from './spotlightPolicyCore';
import { SPOTLIGHT_KIND_RANK, scoreSpotlightCandidate, tokenizeQuery } from './spotlightScoreCore';
import type { SpotlightRankedItem, SpotlightRankRequest, SpotlightRankResult } from './spotlightTypes';

/**
 * 稳定文本比较（按字符编码，避免区域设置差异）。
 * @param left 左值
 * @param right 右值
 * @returns 比较结果
 */
function compareText(left: string, right: string): number {
  if (left < right) {
    return -1;
  }
  if (left > right) {
    return 1;
  }
  return 0;
}

/**
 * 排序比较器：总分降序，命中类型降序，id 升序，path 升序。
 * @param left 左条目
 * @param right 右条目
 * @returns 比较结果
 */
function compareRankedItems(left: SpotlightRankedItem, right: SpotlightRankedItem): number {
  if (left.score.total !== right.score.total) {
    return right.score.total - left.score.total;
  }
  const kindDiff = SPOTLIGHT_KIND_RANK[right.score.matchKind] - SPOTLIGHT_KIND_RANK[left.score.matchKind];
  if (kindDiff !== 0) {
    return kindDiff;
  }
  const idDiff = compareText(left.candidate.id, right.candidate.id);
  if (idDiff !== 0) {
    return idDiff;
  }
  return compareText(left.candidate.path, right.candidate.path);
}

/**
 * Spotlight 排序门面：策略判定、候选截断、打分、稳定排序与 top-N 输出。
 * @param request 排序请求
 * @returns 排序结果
 */
export function rankSpotlight(request: SpotlightRankRequest): SpotlightRankResult {
  const policy = resolveSpotlightPolicy(request.policy);

  // info 默认关闭：未显式启用时不消耗候选、不执行排序
  if (!policy.enabled) {
    return {
      enabled: false,
      localOnly: policy.localOnly,
      considered: 0,
      matched: 0,
      truncated: false,
      items: [],
    };
  }

  const bounded = request.candidates.slice(0, policy.maxCandidates);
  const tokens = tokenizeQuery(request.query);
  if (tokens.length === 0 || bounded.length === 0) {
    return {
      enabled: true,
      localOnly: policy.localOnly,
      considered: bounded.length,
      matched: 0,
      truncated: false,
      items: [],
    };
  }

  const scored: SpotlightRankedItem[] = [];
  for (const candidate of bounded) {
    const score = scoreSpotlightCandidate(candidate, tokens, request.nowMs);
    if (score) {
      scored.push({ candidate, score });
    }
  }

  scored.sort(compareRankedItems);
  const items = scored.slice(0, policy.maxTopN);

  return {
    enabled: true,
    localOnly: policy.localOnly,
    considered: bounded.length,
    matched: scored.length,
    truncated: scored.length > policy.maxTopN,
    items,
  };
}
