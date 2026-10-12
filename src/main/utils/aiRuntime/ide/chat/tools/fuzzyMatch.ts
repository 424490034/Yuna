/**
 * fuzzyMatchCore — 模糊匹配阈值阶梯与主导命中选择
 * 编辑定位的三级置信度阶梯：
 *   0.95 整块模糊 → 0.92 行序列模糊 → 0.8 无缩进回退；
 * 主导命中（可压过其它兄弟候选）需置信度 ≥ 0.97，且与次优候选的差距 ≥ 0.08，
 * 否则视为歧义，交由调用方提示补充上下文。
 */

/** 整块模糊匹配默认阈值 */
export const DEFAULT_FUZZY_THRESHOLD = 0.95;
/** 行序列模糊匹配阈值 */
export const SEQUENCE_FUZZY_THRESHOLD = 0.92;
/** 无缩进深度时的行级回退阈值 */
export const FALLBACK_THRESHOLD = 0.8;
/** 上下文行模糊匹配阈值 */
export const CONTEXT_FUZZY_THRESHOLD = 0.8;
/** 字符级序列回退阈值 */
export const CHARACTER_MATCH_THRESHOLD = 0.92;
/** 主导命中所需的最低置信度 */
export const DOMINANT_FUZZY_MIN_CONFIDENCE = 0.97;
/** 主导命中与次优所需的最小差距 */
export const DOMINANT_FUZZY_DELTA = 0.08;
/** 允许部分匹配所需的最小归一化模式长度 */
export const PARTIAL_MATCH_MIN_LENGTH = 6;
/** 歧义子串匹配所需的最小模式/行长度比 */
export const PARTIAL_MATCH_MIN_RATIO = 0.3;

/** 命中的阶梯层 */
export type FuzzyStage = 'default' | 'sequence' | 'fallback' | 'none';

/** 一项候选命中 */
export interface FuzzyCandidate {
  /** 候选在搜索内容中的序号 */
  index: number;
  /** 置信度（0~1） */
  confidence: number;
  /** 命中文本（可选，供预览） */
  text?: string;
}

/** 阶梯选择结果 */
export interface FuzzySelection {
  /** 选中候选序号；未达阈值时为 null */
  index: number | null;
  /** 选中候选的置信度（未选中时为最优候选置信度） */
  confidence: number;
  /** 命中的阶梯层 */
  stage: FuzzyStage;
  /** 是否为主导命中 */
  dominant: boolean;
}

/**
 * Levenshtein 编辑距离（Unicode 码元口径）
 */
export function levenshteinDistance(a: string, b: string): number {
  const left = Array.from(a);
  const right = Array.from(b);
  if (left.length === 0) {
    return right.length;
  }
  if (right.length === 0) {
    return left.length;
  }
  let row: number[] = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let i = 0; i < left.length; i += 1) {
    const next: number[] = new Array<number>(right.length + 1);
    next[0] = i + 1;
    for (let j = 0; j < right.length; j += 1) {
      const substitution = row[j] + (left[i] === right[j] ? 0 : 1);
      next[j + 1] = Math.min(substitution, row[j + 1] + 1, next[j] + 1);
    }
    row = next;
  }
  return row[right.length];
}

/** 相似度（1 - 编辑距离 / 较长串长度），两侧皆空视为完全一致 */
export function similarity(a: string, b: string): number {
  const longest = Math.max(Array.from(a).length, Array.from(b).length);
  if (longest === 0) {
    return 1;
  }
  return 1 - levenshteinDistance(a, b) / longest;
}

/** 是否构成主导命中（≥0.97 且与次优差距 ≥0.08） */
export function isDominantFuzzy(best: number, second: number | null): boolean {
  if (best < DOMINANT_FUZZY_MIN_CONFIDENCE) {
    return false;
  }
  return second === null || best - second >= DOMINANT_FUZZY_DELTA;
}

/** 按置信度阶梯判定命中的层 */
export function stageFor(confidence: number): FuzzyStage {
  if (confidence >= DEFAULT_FUZZY_THRESHOLD) {
    return 'default';
  }
  if (confidence >= SEQUENCE_FUZZY_THRESHOLD) {
    return 'sequence';
  }
  if (confidence >= FALLBACK_THRESHOLD) {
    return 'fallback';
  }
  return 'none';
}

/** 允许部分匹配的约束（模式足够长、且相对行长占比足够） */
export function partialMatchAllowed(patternLength: number, lineLength: number): boolean {
  if (patternLength < PARTIAL_MATCH_MIN_LENGTH) {
    return false;
  }
  if (lineLength <= 0) {
    return false;
  }
  return patternLength / lineLength >= PARTIAL_MATCH_MIN_RATIO;
}

/**
 * 在候选集中按阈值阶梯选择命中：取置信度最高者为选中，次高者用于主导判定。
 * 未达任何阈值时 index=null，stage='none'，但保留最优置信度供报错话术使用。
 */
export function selectFuzzyCandidate(candidates: readonly FuzzyCandidate[]): FuzzySelection {
  if (candidates.length === 0) {
    return { index: null, confidence: 0, stage: 'none', dominant: false };
  }
  const ranked = [...candidates].sort((a, b) => b.confidence - a.confidence);
  const best = ranked[0];
  const second = ranked[1]?.confidence ?? null;
  const stage = stageFor(best.confidence);
  if (stage === 'none') {
    return { index: null, confidence: best.confidence, stage, dominant: false };
  }
  return {
    index: best.index,
    confidence: best.confidence,
    stage,
    dominant: isDominantFuzzy(best.confidence, second),
  };
}
