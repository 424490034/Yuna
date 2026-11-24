/**
 * fuzzyFileSearchCore — 快速打开文件搜索纯核心（洋葱圈 Core 层）
 *
 * 评分与排序采用经典模糊匹配算法，去除平台依赖（字符码/nls），只保留纯函数语义，便于单测与复用。
 *
 * 职责：
 * - 查询归一化（prepareQuery）：多词空格分片、引号精确子串、路径分隔符归一
 * - 模糊评分（scoreFuzzy 矩阵 DP）：字符命中 + 词首/分隔符/驼峰/连续匹配加成，输出分值 + 命中位置
 * - 条目分层评分（scoreItemFuzzy）：路径恒等 > 标签前缀 > 标签命中 > 标签+描述命中
 * - 排序比较（compareItemsByFuzzyScore）：分值降序 + 紧凑匹配 + 短标签优先 + 字典序兜底
 * - 命中区间（createHighlightRanges）：把匹配位置折叠成 [start,end) 高亮区间
 *
 * 无 IO、无 Electron 依赖；文件扫描与 stat 由 Rpc 层完成后喂入。
 */

/** 查询分片（prepareQuery 产物） */
export type QueryPiece = {
  /** 原始输入 */
  original: string;
  /** 原始输入小写 */
  originalLowercase: string;
  /** 归一化后带路径分隔符的形式 */
  pathNormalized: string;
  /** 去除引号/通配符/空白后的搜索词 */
  normalized: string;
  /** 归一化搜索词小写 */
  normalizedLowercase: string;
  /** 引号包裹 = 精确子串匹配，不做模糊跳跃 */
  expectContiguousMatch: boolean;
};

/** 归一化查询（含多词分片） */
export type PreparedQuery = QueryPiece & {
  /** 按空格拆分后的分片（仅一处及以上分隔时存在） */
  values: QueryPiece[] | undefined;
  /** 查询是否包含路径分隔符 */
  containsPathSeparator: boolean;
};

/** 模糊评分：分值 + 命中位置数组 */
export type FuzzyScore = [number, number[]];

/** 高亮区间 */
export type HighlightRange = { start: number; end: number };

/** 单条搜索命中（渲染端直接消费） */
export type ScoredFileItem = {
  /** 工作区相对路径 */
  path: string;
  /** 展示文件名 */
  label: string;
  /** 展示目录（相对工作区） */
  description: string;
  /** 是否命中最近打开（recent 提权） */
  recent: boolean;
  /** 是否 git 变更文件（git 提权） */
  gitChanged: boolean;
  /** 匹配高亮区间（label / description） */
  labelHighlights: HighlightRange[];
  descriptionHighlights: HighlightRange[];
};

/** 自适应有界评分选项（高频/候选过大时限制精确评分条目数） */
export type SearchAdaptiveOptions = {
  /** 触发自适应的最少候选数（缺省 4000） */
  minItems?: number;
  /** 参与精确评分的条目上限（缺省 4000） */
  scoreBudget?: number;
  /** 候选/全量占比触发阈值（缺省 0.6；未提供 totalCount 时忽略） */
  triggerRatio?: number;
  /** 全量文件数（用于占比判断） */
  totalCount?: number;
  /** 补扫预算：短名单外未评分候选不超过该值时全量补扫，保证结果精确（缺省 4000） */
  refillBudget?: number;
  /** 是否允许近似结果：false 时短名单外候选一律补扫，绝不漏命中（缺省 true） */
  allowApproximate?: boolean;
  /** 强制精确回退：忽略采样，短名单外候选全部补扫（缺省 false） */
  forceExact?: boolean;
};

/** 自适应评分触发/回退原因（可观测，供调用方诊断） */
export type SearchAdaptiveReason =
  /** 未采样，全量精确评分 */
  | 'full'
  /** 采样后预算内全量补扫，结果仍精确 */
  | 'refill'
  /** 采样外仍有未评分候选，结果为近似（可能漏命中） */
  | 'approximate';

/** 搜索结果完整性元信息（供调用方提示是否可能漏命中） */
export type SearchScoredReport = {
  /** 排序后的 top-K 命中 */
  items: ScoredFileItem[];
  /** exact=已覆盖全部候选；approximate=采样导致未评分候选可能含命中 */
  completeness: 'exact' | 'approximate';
  /** 命中数超过 limit 被截断 */
  truncated: boolean;
  /** 候选池总数 */
  candidateCount: number;
  /** 已参与精确评分的候选数 */
  scoredCount: number;
  /** 未参与精确评分的候选数（approximate 时大于 0） */
  unscoredCount: number;
  /** 自适应评分原因 */
  reason: SearchAdaptiveReason;
};

/** searchScoredFiles 选项 */
export type SearchScoredOptions = {
  /** 返回条数上限 */
  limit: number;
  /** 最近打开路径集合（命中者提权置顶，顺序按传入序） */
  recentPaths?: string[];
  /** git 变更路径集合（命中者次置顶） */
  gitChangedPaths?: string[];
  /** 相对路径/绝对路径直接命中校验（query 含路径分隔符时启用） */
  resolveExactPath?: (absOrRel: string) => boolean;
  /** 自适应有界评分（高频字符/候选过大时启用，避免全量 O(n) 精确评分） */
  adaptive?: SearchAdaptiveOptions;
};

const NO_SCORE: FuzzyScore = [0, []];

/** 路径分隔符字符码：Windows 用反斜杠做查询归一化基准，评分时与正斜杠互等 */
const SEP = process.platform === 'win32' ? '\\' : '/';

/** 数字排序 Collator（numeric + base 敏感度） */
let collator: Intl.Collator | null = null;
function numericCollator(): Intl.Collator {
  if (!collator) {
    collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  }
  return collator;
}

/** 字符串是否以查询词开头（忽略大小写） */
function startsWithIgnoreCase(target: string, word: string): boolean {
  return target.length >= word.length && target.slice(0, word.length).toLowerCase() === word.toLowerCase();
}

/** 字符码区间判断：A-Z */
function isUpper(code: number): boolean {
  return code >= 65 && code <= 90;
}

/** 分隔符加分：路径分隔符 5 分，其余常见分隔符 4 分 */
function scoreSeparatorAtPos(charCode: number): number {
  switch (charCode) {
    case 47: // /
    case 92: // \
      return 5;
    case 95: // _
    case 45: // -
    case 46: // .
    case 32: // space
    case 39: // '
    case 34: // "
    case 58: // :
      return 4;
    default:
      return 0;
  }
}

/**
 * 矩阵 DP 模糊评分。
 * 对每个 query 字符在 target 中寻找最佳命中位置，支持非连续跳跃匹配。
 * @returns [分值, 命中位置]；无法匹配返回 [0, []]
 */
export function scoreFuzzy(
  target: string,
  query: string,
  queryLower: string,
  allowNonContiguousMatches: boolean,
): FuzzyScore {
  if (!target || !query) {
    return NO_SCORE; // 目标或查询为空直接返回
  }

  const targetLength = target.length;
  const queryLength = query.length;

  if (targetLength < queryLength) {
    return NO_SCORE; // 查询不可能被包含在目标内
  }

  const targetLower = target.toLowerCase();
  return doScoreFuzzy(query, queryLower, queryLength, target, targetLower, targetLength, allowNonContiguousMatches);
}

function doScoreFuzzy(
  query: string,
  queryLower: string,
  queryLength: number,
  target: string,
  targetLower: string,
  targetLength: number,
  allowNonContiguousMatches: boolean,
): FuzzyScore {
  const scores: number[] = [];
  const matches: number[] = [];

  //
  // 构建评分矩阵：
  // 行 = query 字符，列 = target 字符。每个格子记当前累计分值与前缀连续命中长度。
  // 命中序列通过 diag 传递，非命中从左侧承接（允许跳过 target 字符）。
  //
  for (let queryIndex = 0; queryIndex < queryLength; queryIndex++) {
    const queryIndexOffset = queryIndex * targetLength;
    const queryIndexPreviousOffset = queryIndexOffset - targetLength;

    const queryIndexGtNull = queryIndex > 0;

    const queryCharAtIndex = query[queryIndex];
    const queryLowerCharAtIndex = queryLower[queryIndex];

    for (let targetIndex = 0; targetIndex < targetLength; targetIndex++) {
      const targetIndexGtNull = targetIndex > 0;

      const currentIndex = queryIndexOffset + targetIndex;
      const leftIndex = currentIndex - 1;
      const diagIndex = queryIndexPreviousOffset + targetIndex - 1;

      const leftScore = targetIndexGtNull ? scores[leftIndex] : 0;
      const diagScore = queryIndexGtNull && targetIndexGtNull ? scores[diagIndex] : 0;

      const matchesSequenceLength = queryIndexGtNull && targetIndexGtNull ? matches[diagIndex] : 0;

      // 非首个 query 字符只有在上一 query 字符已有得分时才能产生得分，
      // 确保 query 在 target 上按序命中；否则会因「词首加分」产生错误的过高得分。
      let score: number;
      if (!diagScore && queryIndexGtNull) {
        score = 0;
      } else {
        score = computeCharScore(queryCharAtIndex, queryLowerCharAtIndex, target, targetLower, targetIndex, matchesSequenceLength);
      }

      // 有得分且 ≥ 左侧得分：作为命中序列延续（diag 前进）
      const isValidScore =
        score &&
        diagScore + score >= leftScore &&
        // 允许非连续匹配时不做连续性校验
        (allowNonContiguousMatches ||
          // 连续匹配模式：非首个 query 字符必然是连续命中，否则前面不会有得分
          queryIndexGtNull ||
          // 首个 query 字符要求目标从该位置起连续包含整个查询
          targetLower.startsWith(queryLower, targetIndex));

      if (isValidScore) {
        matches[currentIndex] = matchesSequenceLength + 1;
        scores[currentIndex] = diagScore + score;
      } else {
        matches[currentIndex] = 0;
        scores[currentIndex] = leftScore;
      }
    }
  }

  // 从矩阵右下角回溯命中位置
  const positions: number[] = [];
  let queryIndex = queryLength - 1;
  let targetIndex = targetLength - 1;
  while (queryIndex >= 0 && targetIndex >= 0) {
    const currentIndex = queryIndex * targetLength + targetIndex;
    const match = matches[currentIndex];
    if (match === 0) {
      targetIndex--; // 向左移动
    } else {
      positions.push(targetIndex);

      // 左上移动
      queryIndex--;
      targetIndex--;
    }
  }

  return [scores[queryLength * targetLength - 1], positions.reverse()];
}

function computeCharScore(
  queryCharAtIndex: string,
  queryLowerCharAtIndex: string,
  target: string,
  targetLower: string,
  targetIndex: number,
  matchesSequenceLength: number,
): number {
  let score = 0;

  if (!considerAsEqual(queryLowerCharAtIndex, targetLower[targetIndex])) {
    return score; // 字符不匹配
  }

  // 字符命中基础分
  score += 1;

  // 连续命中加分：前 3 个连续段满额（6/段），之后减半（3/段），抑制超长连续段的过度加成
  if (matchesSequenceLength > 0) {
    score += Math.min(matchesSequenceLength, 3) * 6 + Math.max(0, matchesSequenceLength - 3) * 3;
  }

  // 大小写一致加分
  if (queryCharAtIndex === target[targetIndex]) {
    score += 1;
  }

  // 词首加分
  if (targetIndex === 0) {
    score += 8;
  } else {
    // 分隔符之后加分
    const separatorBonus = scoreSeparatorAtPos(target.charCodeAt(targetIndex - 1));
    if (separatorBonus) {
      score += separatorBonus;
    } else if (isUpper(target.charCodeAt(targetIndex)) && matchesSequenceLength === 0) {
      // 词内大写（驼峰）加分：非连续命中时才给
      score += 2;
    }
  }

  return score;
}

function considerAsEqual(a: string, b: string): boolean {
  if (a === b) {
    return true;
  }

  // 路径分隔符特殊处理：忽略平台差异
  if (a === '/' || a === '\\') {
    return b === '/' || b === '\\';
  }

  return false;
}

/** 把命中位置折叠为高亮区间（相邻位置合并） */
export function createHighlightRanges(positions: number[]): HighlightRange[] {
  const ranges: HighlightRange[] = [];
  for (const pos of positions) {
    const last = ranges[ranges.length - 1];
    if (last && last.end === pos) {
      last.end = pos + 1;
    } else {
      ranges.push({ start: pos, end: pos + 1 });
    }
  }
  return ranges;
}

// ── 查询归一化 ───────────────────────────────────────────────────────────────

/** 引号包裹 = 精确子串匹配 */
function queryExpectsExactMatch(query: string): boolean {
  return query.startsWith('"') && query.endsWith('"');
}

function normalizeQuery(original: string): { pathNormalized: string; normalized: string; normalizedLowercase: string } {
  let pathNormalized: string;
  if (SEP === '\\') {
    pathNormalized = original.replace(/\//g, SEP); // Windows：斜杠转反斜杠
  } else {
    pathNormalized = original.replace(/\\/g, SEP); // POSIX：反斜杠转斜杠
  }

  // 去除帮助更好命中的字符：引号（精确匹配用）、通配符、空白（分片用）、省略号、尾部井号（LSP 修饰）
  const normalized = pathNormalized.replace(/[*…\s"]/g, '').replace(/(?<=.)#$/, '');

  return {
    pathNormalized,
    normalized,
    normalizedLowercase: normalized.toLowerCase(),
  };
}

/**
 * 归一化查询：分片（空格分隔多词）、引号精确匹配、路径分隔符归一。
 * 多词分片要求每个分片都命中（`foo bar` 语义）。
 */
export function prepareQuery(original: string): PreparedQuery {
  if (typeof original !== 'string') {
    original = '';
  }

  const originalLowercase = original.toLowerCase();
  const { pathNormalized, normalized, normalizedLowercase } = normalizeQuery(original);
  const containsPathSeparator = pathNormalized.indexOf(SEP) >= 0;
  const expectExactMatch = queryExpectsExactMatch(original);

  let values: QueryPiece[] | undefined;

  const originalSplit = original.split(' ');
  if (originalSplit.length > 1) {
    for (const originalPiece of originalSplit) {
      const expectExactMatchPiece = queryExpectsExactMatch(originalPiece);
      const piece = normalizeQuery(originalPiece);

      if (piece.normalized) {
        if (!values) {
          values = [];
        }
        values.push({
          original: originalPiece,
          originalLowercase: originalPiece.toLowerCase(),
          pathNormalized: piece.pathNormalized,
          normalized: piece.normalized,
          normalizedLowercase: piece.normalizedLowercase,
          expectContiguousMatch: expectExactMatchPiece,
        });
      }
    }
  }

  return {
    original,
    originalLowercase,
    pathNormalized,
    normalized,
    normalizedLowercase,
    values,
    containsPathSeparator,
    expectContiguousMatch: expectExactMatch,
  };
}

// ── 条目分层评分 ─────────────────────────────────────────────────────────────

const PATH_IDENTITY_SCORE = 1 << 18;
const LABEL_PREFIX_SCORE_THRESHOLD = 1 << 17;
const LABEL_SCORE_THRESHOLD = 1 << 16;

/** 路径恒等命中（最优先） */
export function isPathIdentityScore(score: number): boolean {
  return score === PATH_IDENTITY_SCORE;
}

/** label 前缀命中段（≥LABEL_PREFIX 阈值） */
export function isLabelPrefixScore(score: number): boolean {
  return score >= LABEL_PREFIX_SCORE_THRESHOLD;
}

/** label 命中段（≥LABEL 阈值） */
export function isLabelScore(score: number): boolean {
  return score >= LABEL_SCORE_THRESHOLD;
}

/** 单个查询分片对 (label, description, path) 评分 */
function doScoreItemFuzzySingle(
  label: string,
  description: string | undefined,
  path: string | undefined,
  query: QueryPiece,
  preferLabelMatches: boolean,
  allowNonContiguousMatches: boolean,
): { score: number; labelMatch: HighlightRange[]; descriptionMatch: HighlightRange[] } {
  // 优先标签匹配（未含路径分隔符，或无描述）
  if (preferLabelMatches || !description) {
    const [labelScore, labelPositions] = scoreFuzzyWithPositions(
      label,
      query.normalized,
      query.normalizedLowercase,
      allowNonContiguousMatches && !query.expectContiguousMatch,
    );
    if (labelScore) {
      const labelPrefixMatch = startsWithIgnoreCase(label, query.normalized);
      let baseScore: number;
      if (labelPrefixMatch) {
        baseScore = LABEL_PREFIX_SCORE_THRESHOLD;
        // 短标签加成：`window.ts` 比 `windowActions.ts` 更贴近 `window`
        const prefixLengthBoost = Math.round((query.normalized.length / label.length) * 100);
        baseScore += prefixLengthBoost;
      } else {
        baseScore = LABEL_SCORE_THRESHOLD;
      }

      return {
        score: baseScore + labelScore,
        labelMatch: labelPrefixMatch
          ? [{ start: 0, end: query.normalized.length }]
          : labelPositions,
        descriptionMatch: [],
      };
    }
  }

  // 标签 + 描述联合匹配（路径场景：description 为相对目录，追加分隔符后整体评分）
  if (description) {
    const descriptionPrefix = path ? `${description}${SEP}` : description;
    const descriptionPrefixLength = descriptionPrefix.length;
    const descriptionAndLabel = `${descriptionPrefix}${label}`;

    const [labelDescriptionScore, labelDescriptionPositions] = scoreFuzzyWithPositions(
      descriptionAndLabel,
      query.normalized,
      query.normalizedLowercase,
      allowNonContiguousMatches && !query.expectContiguousMatch,
    );
    if (labelDescriptionScore) {
      const labelMatch: HighlightRange[] = [];
      const descriptionMatch: HighlightRange[] = [];
      for (const hit of labelDescriptionPositions) {
        if (hit.start < descriptionPrefixLength && hit.end > descriptionPrefixLength) {
          // 命中横跨描述与标签分界：拆分
          labelMatch.push({ start: 0, end: hit.end - descriptionPrefixLength });
          descriptionMatch.push({ start: hit.start, end: descriptionPrefixLength });
        } else if (hit.start >= descriptionPrefixLength) {
          labelMatch.push({ start: hit.start - descriptionPrefixLength, end: hit.end - descriptionPrefixLength });
        } else {
          descriptionMatch.push(hit);
        }
      }

      return { score: labelDescriptionScore, labelMatch, descriptionMatch };
    }
  }

  return { score: 0, labelMatch: [], descriptionMatch: [] };
}

/** 多词分片联合评分：每个分片都必须命中，总分为分片得分之和 */
function doScoreItemFuzzyMultiple(
  label: string,
  description: string | undefined,
  path: string | undefined,
  query: QueryPiece[],
  preferLabelMatches: boolean,
  allowNonContiguousMatches: boolean,
): { score: number; labelMatch: HighlightRange[]; descriptionMatch: HighlightRange[] } {
  let totalScore = 0;
  const totalLabelMatches: HighlightRange[] = [];
  const totalDescriptionMatches: HighlightRange[] = [];

  for (const queryPiece of query) {
    const { score, labelMatch, descriptionMatch } = doScoreItemFuzzySingle(
      label,
      description,
      path,
      queryPiece,
      preferLabelMatches,
      allowNonContiguousMatches,
    );
    if (score === 0) {
      return { score: 0, labelMatch: [], descriptionMatch: [] }; // 任一分片未命中即整体不匹配
    }

    totalScore += score;
    totalLabelMatches.push(...labelMatch);
    totalDescriptionMatches.push(...descriptionMatch);
  }

  return {
    score: totalScore,
    labelMatch: normalizeRanges(totalLabelMatches),
    descriptionMatch: normalizeRanges(totalDescriptionMatches),
  };
}

/**
 * 条目分层评分：
 * 1. 路径恒等最高
 * 2. label 前缀命中 > label 一般命中 > label+description 联合命中
 * 3. 多词分片要求全命中
 * @returns score=0 表示不匹配
 */
export function scoreItemFuzzy(
  label: string,
  description: string | undefined,
  path: string | undefined,
  query: PreparedQuery,
  allowNonContiguousMatches = true,
): { score: number; labelMatch: HighlightRange[]; descriptionMatch: HighlightRange[] } {
  if (!label || !query.normalized) {
    return { score: 0, labelMatch: [], descriptionMatch: [] };
  }

  const preferLabelMatches = !path || !query.containsPathSeparator;

  // 路径恒等最高
  if (path) {
    const queryPathNorm = query.pathNormalized.toLowerCase().replace(/\//g, '\\');
    const targetPathNorm = path.toLowerCase().replace(/\//g, '\\');
    if (queryPathNorm === targetPathNorm) {
      return {
        score: PATH_IDENTITY_SCORE,
        labelMatch: [{ start: 0, end: label.length }],
        descriptionMatch: description ? [{ start: 0, end: description.length }] : [],
      };
    }
  }

  // 多词分片
  if (query.values && query.values.length > 1) {
    return doScoreItemFuzzyMultiple(label, description, path, query.values, preferLabelMatches, allowNonContiguousMatches);
  }

  // 单分片
  return doScoreItemFuzzySingle(label, description, path, query, preferLabelMatches, allowNonContiguousMatches);
}

/** scoreFuzzy 便捷包装：返回 [分值, 高亮区间]，0 表示不匹配 */
function scoreFuzzyWithPositions(
  target: string,
  query: string,
  queryLower: string,
  allowNonContiguous: boolean,
): [number, HighlightRange[]] {
  if (!target || !query) {
    return [0, []];
  }
  if (target.length < query.length) {
    return [0, []];
  }

  const result = scoreFuzzy(target, query, queryLower, allowNonContiguous);
  if (!result[0]) {
    return [0, []];
  }
  return [result[0], createHighlightRanges(result[1])];
}

/** 合并重叠/相邻的高亮区间 */
function normalizeRanges(matches: HighlightRange[]): HighlightRange[] {
  const sorted = [...matches].sort((a, b) => a.start - b.start);
  const normalized: HighlightRange[] = [];
  let current: HighlightRange | undefined;
  for (const match of sorted) {
    if (!current || current.end < match.start) {
      current = { start: match.start, end: match.end };
      normalized.push(current);
    } else {
      current.start = Math.min(current.start, match.start);
      current.end = Math.max(current.end, match.end);
    }
  }
  return normalized;
}

/**
 * 为已命中的文本生成高亮区间：优先用评分命中（覆盖驼峰/跳跃），
 * 评分不命中时回落连续子串位置（LSP 等外部匹配源场景）。
 */
export function highlightSubstringMatches(text: string, query: string): HighlightRange[] {
  const prepared = prepareQuery(query);
  if (!prepared.normalized) {
    return [];
  }
  const { score, labelMatch } = scoreItemFuzzy(text, undefined, undefined, prepared);
  if (score > 0 && labelMatch.length) {
    return labelMatch;
  }
  const idx = text.toLowerCase().indexOf(prepared.normalizedLowercase);
  if (idx >= 0) {
    return [{ start: idx, end: idx + prepared.normalized.length }];
  }
  return [];
}

// ── 排序比较器 ───────────────────────────────────────────────────────────────

type ScoredEntry = {
  item: ScoredFileItem;
  score: number;
  labelMatch: HighlightRange[];
  descriptionMatch: HighlightRange[];
};

function compareByMatchLength(a: HighlightRange[], b: HighlightRange[]): number {
  if (!a.length && !b.length) {
    return 0;
  }
  if (!b.length) {
    return -1;
  }
  if (!a.length) {
    return 1;
  }

  const matchStartA = a[0].start;
  const matchEndA = a[a.length - 1].end;
  const matchLengthA = matchEndA - matchStartA;

  const matchStartB = b[0].start;
  const matchEndB = b[b.length - 1].end;
  const matchLengthB = matchEndB - matchStartB;

  // 更紧凑的匹配更优
  return matchLengthA === matchLengthB ? 0 : matchLengthB < matchLengthA ? 1 : -1;
}

function computeMatchDistance(entry: ScoredEntry): number {
  let matchStart = -1;
  let matchEnd = -1;

  if (entry.descriptionMatch.length) {
    matchStart = entry.descriptionMatch[0].start;
  } else if (entry.labelMatch.length) {
    matchStart = entry.labelMatch[0].start;
  }

  if (entry.labelMatch.length) {
    matchEnd = entry.labelMatch[entry.labelMatch.length - 1].end;
    if (entry.descriptionMatch.length) {
      matchEnd += entry.item.description.length;
    }
  } else if (entry.descriptionMatch.length) {
    matchEnd = entry.descriptionMatch[entry.descriptionMatch.length - 1].end;
  }

  return matchEnd - matchStart;
}

/**
 * 按查询词做前缀优先比较：前缀命中优于非前缀；同为前缀命中时短者优先。
 * 返回 0 表示该层级无差异，交由下一层比较。
 */
function compareByPrefix(one: string, other: string, lookFor: string): number {
  if (!lookFor) {
    return 0;
  }
  const a = one.toLowerCase();
  const b = other.toLowerCase();
  const aPrefix = a.startsWith(lookFor);
  const bPrefix = b.startsWith(lookFor);
  if (aPrefix !== bPrefix) {
    return aPrefix ? -1 : 1;
  }
  if (aPrefix && bPrefix && a.length !== b.length) {
    return a.length - b.length;
  }
  return 0;
}

/**
 * 查询感知比较：前缀命中 → 后缀命中 → 数字序文件名 → 小写字典序。
 * 用于兜底层，保证「以查询词开头的条目」排在同等分值的其他条目之前。
 */
function compareAnything(one: string, other: string, lookFor: string): number {
  const prefixCompare = compareByPrefix(one, other, lookFor);
  if (prefixCompare) {
    return prefixCompare;
  }

  const aLower = one.toLowerCase();
  const bLower = other.toLowerCase();
  const aSuffix = lookFor ? aLower.endsWith(lookFor) : false;
  const bSuffix = lookFor ? bLower.endsWith(lookFor) : false;
  if (aSuffix !== bSuffix) {
    return aSuffix ? -1 : 1;
  }

  const fileNameResult = numericCollator().compare(aLower, bLower);
  if (fileNameResult !== 0) {
    return fileNameResult;
  }
  return aLower.localeCompare(bLower);
}

/** 兜底排序：标签+描述长度 → 路径长度 → 查询感知比较（标签 → 描述 → 路径） */
function fallbackCompare(a: ScoredEntry, b: ScoredEntry, lookFor: string): number {
  const labelLenA = a.item.label.length;
  const labelLenB = b.item.label.length;
  const descA = a.item.description;
  const descB = b.item.description;
  const labelDescriptionALength = labelLenA + descA.length;
  const labelDescriptionBLength = labelLenB + descB.length;
  if (labelDescriptionALength !== labelDescriptionBLength) {
    return labelDescriptionALength - labelDescriptionBLength;
  }

  const pathA = a.item.path;
  const pathB = b.item.path;
  if (pathA.length !== pathB.length) {
    return pathA.length - pathB.length;
  }

  if (a.item.label !== b.item.label) {
    return compareAnything(a.item.label, b.item.label, lookFor);
  }
  if (descA !== descB) {
    return compareAnything(descA, descB, lookFor);
  }
  if (pathA !== pathB) {
    return compareAnything(pathA, pathB, lookFor);
  }
  return 0;
}

/**
 * 按模糊得分排序两个条目。
 * 降序：路径恒等 > label 匹配段 > label+description 联合 > 紧凑 > 短标签 > 查询感知兜底。
 * @param lookFor 归一化查询词（供兜底层做前缀/后缀优先比较）
 */
export function compareItemsByFuzzyScore(a: ScoredEntry, b: ScoredEntry, lookFor = ''): number {
  const scoreA = a.score;
  const scoreB = b.score;

  // 1) 路径恒等最高
  if (scoreA === PATH_IDENTITY_SCORE || scoreB === PATH_IDENTITY_SCORE) {
    if (scoreA !== scoreB) {
      return scoreA === PATH_IDENTITY_SCORE ? -1 : 1;
    }
  }

  // 2) label 命中段：分值优先；同段时更紧凑、更短标签优先
  if (scoreA > LABEL_SCORE_THRESHOLD || scoreB > LABEL_SCORE_THRESHOLD) {
    if (scoreA !== scoreB) {
      return scoreA > scoreB ? -1 : 1;
    }

    if (scoreA < LABEL_PREFIX_SCORE_THRESHOLD && scoreB < LABEL_PREFIX_SCORE_THRESHOLD) {
      const comparedByMatchLength = compareByMatchLength(a.labelMatch, b.labelMatch);
      if (comparedByMatchLength !== 0) {
        return comparedByMatchLength;
      }
    }

    if (a.item.label.length !== b.item.label.length) {
      return a.item.label.length - b.item.label.length;
    }
  }

  // 3) 联合分值
  if (scoreA !== scoreB) {
    return scoreA > scoreB ? -1 : 1;
  }

  // 4) 同分：label 命中优先于仅有 description 命中
  const aHasLabel = a.labelMatch.length > 0;
  const bHasLabel = b.labelMatch.length > 0;
  if (aHasLabel !== bHasLabel) {
    return aHasLabel ? -1 : 1;
  }

  // 5) 同分：更紧凑的 (label+description) 匹配优先
  const distA = computeMatchDistance(a);
  const distB = computeMatchDistance(b);
  if (distA !== -1 && distB !== -1 && distA !== distB) {
    return distA < distB ? -1 : 1;
  }

  // 6) 兜底排序（查询感知：前缀命中优先）
  return fallbackCompare(a, b, lookFor);
}

// ── 高层搜索入口 ─────────────────────────────────────────────────────────────

/** 提取文件名（正斜杠相对路径最后一段） */
function fileBasename(rel: string): string {
  const n = rel.replace(/\\/g, '/');
  return n.split('/').pop() || n;
}

/** 提取父目录（正斜杠相对路径去掉最后一段；无目录返回空串） */
function parentDir(rel: string): string {
  const n = rel.replace(/\\/g, '/');
  const i = n.lastIndexOf('/');
  return i <= 0 ? '' : n.slice(0, i);
}

/** 自适应评分默认触发条数 */
const ADAPTIVE_MIN_ITEMS = 4000;

/** 自适应评分默认预算（参与精确评分的条目上限） */
const ADAPTIVE_SCORE_BUDGET = 4000;

/** 自适应评分默认候选占比触发阈值 */
const ADAPTIVE_TRIGGER_RATIO = 0.6;

/** 自适应评分默认补扫预算（短名单外未评分候选不超过该值时全量补扫保证精确） */
const ADAPTIVE_REFILL_BUDGET = 4000;

/** 解析非负整数选项，非法值回退缺省 */
function resolveBudget(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : fallback;
}

/** 自适应候选：路径、分层（0 前缀 / 1 后缀 / 2 包含 / 3 其他）、标签长度 */
type AdaptiveCandidate = { path: string; tier: number; labelLength: number };

/**
 * 规划自适应短名单：前缀/后缀/包含候选项按层与长度优先，其余按预算均匀采样。
 * 返回 null 表示不启用有界评分（走全量）。
 */
function planAdaptiveShortlist(
  paths: readonly string[],
  prepared: PreparedQuery,
  priorityPaths: readonly string[],
  adaptive: SearchAdaptiveOptions | undefined,
): string[] | null {
  if (!adaptive || !prepared.normalized) {
    return null;
  }
  const minItems = adaptive.minItems ?? ADAPTIVE_MIN_ITEMS;
  if (paths.length < Math.max(1, minItems)) {
    return null;
  }
  if (typeof adaptive.totalCount === 'number' && adaptive.totalCount > 0) {
    const ratio = paths.length / adaptive.totalCount;
    if (ratio < (adaptive.triggerRatio ?? ADAPTIVE_TRIGGER_RATIO)) {
      return null;
    }
  }
  const budget = Math.max(1, Math.floor(adaptive.scoreBudget ?? ADAPTIVE_SCORE_BUDGET));
  // 路径统一正斜杠后再做廉价分层匹配（与候选清单键形态一致，Windows 反斜杠归一）
  const queryLower = prepared.normalizedLowercase.replace(/\\/g, '/');
  const pieces = (prepared.values && prepared.values.length > 1
    ? prepared.values.map((piece) => piece.normalizedLowercase)
    : [prepared.normalizedLowercase]
  ).map((piece) => piece.replace(/\\/g, '/'));
  const prioritySet = new Set(priorityPaths);
  const strong: AdaptiveCandidate[] = [];
  const weak: AdaptiveCandidate[] = [];
  const priorityHits: string[] = [];
  for (const path of paths) {
    const slash = path.lastIndexOf('/');
    const label = slash >= 0 ? path.slice(slash + 1) : path;
    const labelLower = label.toLowerCase();
    let tier: number;
    if (queryLower && labelLower.startsWith(queryLower)) {
      tier = 0;
    } else if (queryLower && labelLower.endsWith(queryLower)) {
      tier = 1;
    } else if (queryLower && labelLower.includes(queryLower)) {
      tier = 2;
    } else {
      const pathLower = path.toLowerCase();
      tier = pieces.every((piece) => pathLower.includes(piece)) ? 2 : 3;
    }
    if (prioritySet.has(path)) {
      priorityHits.push(path);
    }
    if (tier === 3) {
      weak.push({ path, tier, labelLength: label.length });
    } else {
      strong.push({ path, tier, labelLength: label.length });
    }
  }
  // 强候选按层 → 短标签 → 字典序排序，保持排序语义稳定
  strong.sort((a, b) => {
    if (a.tier !== b.tier) {
      return a.tier - b.tier;
    }
    if (a.labelLength !== b.labelLength) {
      return a.labelLength - b.labelLength;
    }
    return a.path < b.path ? -1 : a.path > b.path ? 1 : 0;
  });
  const selected: string[] = [];
  const seen = new Set<string>();
  const push = (path: string): void => {
    if (selected.length >= budget || seen.has(path)) {
      return;
    }
    seen.add(path);
    selected.push(path);
  };
  // 最近打开/git 变更优先保留，不受采样裁剪
  for (const path of priorityHits) {
    push(path);
  }
  for (const candidate of strong) {
    push(candidate.path);
  }
  const remaining = budget - selected.length;
  if (remaining > 0 && weak.length > 0) {
    if (weak.length <= remaining) {
      for (const candidate of weak) {
        push(candidate.path);
      }
    } else {
      // 均匀采样覆盖整个弱候选区间，避免只命中字典序靠前片段
      const step = weak.length / remaining;
      for (let index = 0; index < remaining; index += 1) {
        push(weak[Math.floor(index * step)].path);
      }
    }
  }
  return selected;
}

/**
 * 主入口：对工作区相对路径集合做模糊评分排序，返回 top-K 命中（含高亮区间）。
 *
 * 优先级：recent 提权 > git 变更提权 > 相对路径直接命中 > 评分排序 top-K。
 * 自适应采样触发时按补扫预算精确回退，无法精确覆盖时以近似状态返回，避免静默漏命中。
 * @param paths 工作区相对路径（正斜杠；不含目录项）
 * @param query 原始查询
 * @param options 搜索选项
 */
export function searchScoredFilesReport(
  paths: string[],
  query: string,
  options: SearchScoredOptions,
): SearchScoredReport {
  const prepared = prepareQuery(query);
  const limit = options.limit > 0 ? options.limit : 1;

  // 空查询：recent / git 变更优先，其余按文件名字典序（评分无意义）
  if (!prepared.normalized) {
    const all: ScoredFileItem[] = [];
    const seen = new Set<string>();
    const pushAll = (list: string[], recent: boolean, gitChanged: boolean) => {
      for (const p of list) {
        if (seen.has(p)) {
          continue;
        }
        seen.add(p);
        all.push({
          path: p,
          label: fileBasename(p),
          description: parentDir(p),
          recent,
          gitChanged,
          labelHighlights: [],
          descriptionHighlights: [],
        });
      }
    };
    pushAll(options.recentPaths ?? [], true, false);
    if (options.gitChangedPaths) {
      const gitSet = new Set(options.gitChangedPaths);
      pushAll(paths.filter((p) => gitSet.has(p)), false, true);
    }
    // 其余按字典序补充
    const rest = paths
      .filter((p) => !seen.has(p))
      .sort((a, b) => numericCollator().compare(a, b));
    pushAll(rest, false, false);
    return {
      items: all.slice(0, limit),
      completeness: 'exact',
      truncated: all.length > limit,
      candidateCount: all.length,
      scoredCount: all.length,
      unscoredCount: 0,
      reason: 'full',
    };
  }

  // 相对路径/绝对路径直接命中（query 含分隔符时校验磁盘存在，置顶返回）
  const exactMatches: string[] = [];
  if (prepared.containsPathSeparator && options.resolveExactPath) {
    for (const candidate of [prepared.original, prepared.pathNormalized]) {
      const resolved = candidate.replace(/\\/g, '/');
      if (resolved && options.resolveExactPath(resolved)) {
        exactMatches.push(resolved);
      }
    }
  }

  const recentSet = new Set((options.recentPaths ?? []).map((p) => p.replace(/\\/g, '/')));
  const gitSet = new Set((options.gitChangedPaths ?? []).map((p) => p.replace(/\\/g, '/')));

  // 高频/候选过大时先规划有界短名单；规划异常回退全量，绝不因优化漏结果
  let shortlist: string[] | null = null;
  try {
    shortlist = planAdaptiveShortlist(paths, prepared, [...recentSet, ...gitSet], options.adaptive);
  } catch {
    shortlist = null;
  }
  const candidatePool = shortlist ?? paths;
  const pool = shortlist === null ? null : new Set(shortlist);
  // 短名单外未评分候选（全量模式下为空）；按集合去重后回填
  const unscoredPaths = pool ? paths.filter((p) => !pool.has(p)) : [];
  const refillBudget = resolveBudget(options.adaptive?.refillBudget, ADAPTIVE_REFILL_BUDGET);
  const allowApproximate = options.adaptive?.allowApproximate !== false;
  const forceExact = options.adaptive?.forceExact === true;
  // 精确回退条件：预算内可补扫、强制精确或不允许近似
  const shouldRefill =
    unscoredPaths.length > 0 && (forceExact || !allowApproximate || unscoredPaths.length <= refillBudget);

  const scored: ScoredEntry[] = [];
  const scoreInto = (p: string): void => {
    const label = fileBasename(p);
    const description = parentDir(p);
    const { score, labelMatch, descriptionMatch } = scoreItemFuzzy(label, description || undefined, p, prepared);
    if (score === 0) {
      return;
    }
    scored.push({
      item: {
        path: p,
        label,
        description,
        recent: recentSet.has(p),
        gitChanged: gitSet.has(p),
        labelHighlights: labelMatch,
        descriptionHighlights: descriptionMatch,
      },
      score,
      labelMatch,
      descriptionMatch,
    });
  };
  for (const p of candidatePool) {
    scoreInto(p);
  }
  // 预算内补扫：把短名单外候选纳入精确评分，保持排序/截断语义一致
  if (shouldRefill) {
    for (const p of unscoredPaths) {
      scoreInto(p);
    }
  }
  const unscoredCount = shouldRefill ? 0 : unscoredPaths.length;
  const completeness: SearchScoredReport['completeness'] = unscoredCount > 0 ? 'approximate' : 'exact';
  let reason: SearchAdaptiveReason;
  if (pool === null || unscoredPaths.length === 0) {
    reason = 'full';
  } else if (shouldRefill) {
    reason = 'refill';
  } else {
    reason = 'approximate';
  }
  const scoredCount = candidatePool.length + (shouldRefill ? unscoredPaths.length : 0);

  // 兜底层需要查询词做前缀/后缀优先比较，故用带 lookFor 的包装
  scored.sort((a, b) => compareItemsByFuzzyScore(a, b, prepared.normalized));

  const out: ScoredFileItem[] = [];
  const seen = new Set<string>();

  // 1) exact 直接命中置顶（顺序保留）
  for (const p of exactMatches) {
    if (seen.has(p)) {
      continue;
    }
    seen.add(p);
    const label = fileBasename(p);
    out.push({
      path: p,
      label,
      description: parentDir(p),
      recent: recentSet.has(p),
      gitChanged: gitSet.has(p),
      labelHighlights: [{ start: 0, end: query.length }],
      descriptionHighlights: [],
    });
  }

  // 2) recent 命中（保留传入顺序）
  for (const p of options.recentPaths ?? []) {
    const norm = p.replace(/\\/g, '/');
    if (seen.has(norm)) {
      continue;
    }
    const entry = scored.find((s) => s.item.path === norm);
    if (!entry) {
      continue;
    }
    seen.add(norm);
    out.push(entry.item);
  }

  // 3) git 变更命中（保留文件原序）
  for (const p of options.gitChangedPaths ?? []) {
    const norm = p.replace(/\\/g, '/');
    if (seen.has(norm)) {
      continue;
    }
    const entry = scored.find((s) => s.item.path === norm);
    if (!entry) {
      continue;
    }
    seen.add(norm);
    out.push(entry.item);
  }

  // 4) 其余按得分降序（构建完整命中集以准确判定截断）
  for (const entry of scored) {
    if (seen.has(entry.item.path)) {
      continue;
    }
    seen.add(entry.item.path);
    out.push(entry.item);
  }

  return {
    items: out.slice(0, limit),
    completeness,
    truncated: out.length > limit,
    candidateCount: paths.length,
    scoredCount,
    unscoredCount,
    reason,
  };
}

/** 主入口便捷包装：仅返回排序后的 top-K 命中 */
export function searchScoredFiles(paths: string[], query: string, options: SearchScoredOptions): ScoredFileItem[] {
  return searchScoredFilesReport(paths, query, options).items;
}
