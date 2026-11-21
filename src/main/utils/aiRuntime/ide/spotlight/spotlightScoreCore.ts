/**
 * Spotlight 打分子核心：名称/路径命中、basename 奖励、深度与可选本地信号。
 * 仅做确定性纯计算，不联网、不调用模型、不引入外部评分。
 */

import type {
  SpotlightCandidate,
  SpotlightMatchKind,
  SpotlightScoreBreakdown,
} from './spotlightTypes';

/** 名称精确命中分 */
const NAME_EXACT_SCORE = 1_000;

/** 名称前缀命中分 */
const NAME_PREFIX_SCORE = 700;

/** 名称子串命中分 */
const NAME_SUBSTRING_SCORE = 400;

/** 路径精确命中分 */
const PATH_EXACT_SCORE = 500;

/** 路径前缀命中分 */
const PATH_PREFIX_SCORE = 300;

/** 路径子串命中分 */
const PATH_SUBSTRING_SCORE = 150;

/** basename 命中奖励分 */
const BASENAME_BONUS = 120;

/** 每层路径深度惩罚分 */
const DEPTH_PENALTY_PER_LEVEL = 15;

/** 时间新近分上限 */
const RECENCY_MAX_SCORE = 40;

/** 时间衰减窗口（天） */
const RECENCY_WINDOW_DAYS = 30;

/** 体积分上限 */
const SIZE_MAX_SCORE = 10;

/** 体积归一化参考字节数 */
const SIZE_REFERENCE_BYTES = 1_048_576;

/** 一天的毫秒数 */
const DAY_MS = 86_400_000;

/** 单次匹配结果 */
export interface SpotlightMatchInfo {
  /** 命中类型 */
  kind: SpotlightMatchKind;
  /** 命中分值 */
  score: number;
}

/** 命中类型优先级（数值越大越优先） */
export const SPOTLIGHT_KIND_RANK: Record<SpotlightMatchKind, number> = {
  exact: 3,
  prefix: 2,
  substring: 1,
  none: 0,
};

/** 空匹配 */
const NO_MATCH: SpotlightMatchInfo = { kind: 'none', score: 0 };

/**
 * 归一化文本：去首尾空白并转小写。
 * @param value 原始文本
 * @returns 归一化文本
 */
function normalizeText(value: string): string {
  return value.trim().toLowerCase();
}

/**
 * 拆分查询词：按空白切分并去空。
 * @param query 查询串
 * @returns 归一化查询词数组
 */
export function tokenizeQuery(query: string): string[] {
  return normalizeText(query).split(/\s+/).filter((token) => token.length > 0);
}

/**
 * 拆分路径片段（统一分隔符并去空段）。
 * @param target 路径
 * @returns 路径片段数组
 */
function pathSegments(target: string): string[] {
  return target.replace(/\\/g, '/').split('/').filter((segment) => segment.length > 0);
}

/**
 * 取路径 basename。
 * @param target 路径
 * @returns 归一化 basename（无片段时为空串）
 */
function pathBasename(target: string): string {
  const segments = pathSegments(target);
  return normalizeText(segments[segments.length - 1] ?? '');
}

/**
 * 取候选展示名称（显式 name 优先，否则回退 basename）。
 * @param candidate 候选
 * @returns 归一化展示名称
 */
function displayName(candidate: SpotlightCandidate): string {
  const explicit = candidate.name ? normalizeText(candidate.name) : '';
  return explicit.length > 0 ? explicit : pathBasename(candidate.path);
}

/**
 * 计算单字段命中类型与分值。
 * @param haystack 被匹配字段（已归一化）
 * @param token 查询词（已归一化）
 * @param exact 精确命中分
 * @param prefix 前缀命中分
 * @param substring 子串命中分
 * @returns 命中信息
 */
function matchField(
  haystack: string,
  token: string,
  exact: number,
  prefix: number,
  substring: number,
): SpotlightMatchInfo {
  // info 空字段或空查询词不产生命中
  if (haystack.length === 0 || token.length === 0) {
    return NO_MATCH;
  }
  if (haystack === token) {
    return { kind: 'exact', score: exact };
  }
  if (haystack.startsWith(token)) {
    return { kind: 'prefix', score: prefix };
  }
  if (haystack.includes(token)) {
    return { kind: 'substring', score: substring };
  }
  return NO_MATCH;
}

/**
 * 取更优的命中信息（优先级高者胜，同级取高分）。
 * @param left 命中信息
 * @param right 命中信息
 * @returns 更优命中信息
 */
function betterMatch(left: SpotlightMatchInfo, right: SpotlightMatchInfo): SpotlightMatchInfo {
  if (SPOTLIGHT_KIND_RANK[right.kind] > SPOTLIGHT_KIND_RANK[left.kind]) {
    return right;
  }
  if (SPOTLIGHT_KIND_RANK[right.kind] === SPOTLIGHT_KIND_RANK[left.kind] && right.score > left.score) {
    return right;
  }
  return left;
}

/**
 * 计算时间新近分。
 * @param mtimeMs 修改时间
 * @param nowMs 当前时间
 * @returns 新近分（无有效信号时为 0）
 */
function scoreRecency(mtimeMs: number | undefined, nowMs: number | undefined): number {
  // info 两个时间信号必须同时有效才计算
  if (mtimeMs === undefined || nowMs === undefined || !Number.isFinite(mtimeMs) || !Number.isFinite(nowMs)) {
    return 0;
  }
  const ageDays = Math.max(0, nowMs - mtimeMs) / DAY_MS;
  if (ageDays >= RECENCY_WINDOW_DAYS) {
    return 0;
  }
  return RECENCY_MAX_SCORE * (1 - ageDays / RECENCY_WINDOW_DAYS);
}

/**
 * 计算体积分（越小越高）。
 * @param sizeBytes 文件字节数
 * @returns 体积分（无有效信号时为 0）
 */
function scoreSize(sizeBytes: number | undefined): number {
  // info 非法或负值不产生信号
  if (sizeBytes === undefined || !Number.isFinite(sizeBytes) || sizeBytes < 0) {
    return 0;
  }
  const ratio = Math.min(1, Math.log10(sizeBytes + 1) / Math.log10(SIZE_REFERENCE_BYTES + 1));
  return (1 - ratio) * SIZE_MAX_SCORE;
}

/**
 * 对单个候选打分。
 * @param candidate 候选
 * @param tokens 查询词数组
 * @param nowMs 当前时间
 * @returns 评分明细（任一查询词未命中时返回 null）
 */
export function scoreSpotlightCandidate(
  candidate: SpotlightCandidate,
  tokens: readonly string[],
  nowMs: number | undefined,
): SpotlightScoreBreakdown | null {
  const name = displayName(candidate);
  const basename = pathBasename(candidate.path);
  const pathText = normalizeText(candidate.path.replace(/\\/g, '/'));
  let nameScore = 0;
  let pathScore = 0;
  let bestKind: SpotlightMatchKind = 'none';
  let basenameMatched = false;

  for (const token of tokens) {
    const nameMatch = matchField(name, token, NAME_EXACT_SCORE, NAME_PREFIX_SCORE, NAME_SUBSTRING_SCORE);
    const pathMatch = matchField(pathText, token, PATH_EXACT_SCORE, PATH_PREFIX_SCORE, PATH_SUBSTRING_SCORE);
    const tokenBest = betterMatch(nameMatch, pathMatch);
    // info 任一查询词未命中则整条候选不参与排序
    if (tokenBest.kind === 'none') {
      return null;
    }
    nameScore += nameMatch.score;
    pathScore += pathMatch.score;
    bestKind = betterMatch({ kind: bestKind, score: 0 }, tokenBest).kind;
    if (matchField(basename, token, 1, 1, 1).kind !== 'none') {
      basenameMatched = true;
    }
  }

  const depth = Math.max(0, pathSegments(candidate.path).length - 1);
  const depthPenalty = -DEPTH_PENALTY_PER_LEVEL * depth;
  const basenameBonus = basenameMatched ? BASENAME_BONUS : 0;
  const recencyScore = scoreRecency(candidate.signals?.mtimeMs, nowMs);
  const sizeScore = scoreSize(candidate.signals?.sizeBytes);
  const total = nameScore + pathScore + basenameBonus + depthPenalty + recencyScore + sizeScore;

  return {
    matchKind: bestKind,
    nameScore,
    pathScore,
    basenameBonus,
    depthPenalty,
    recencyScore,
    sizeScore,
    total,
  };
}
