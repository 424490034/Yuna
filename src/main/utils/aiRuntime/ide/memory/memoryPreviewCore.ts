/**
 * memoryPreviewCore — 记忆回溯预览与原文保全纯核心（无 IO）
 *
 * 口径：
 * - 长记忆因中段命中被召回时，选出覆盖查询词组最多的窗口并尽量居中，两端加省略号；
 * - 无命中时回退头部，CJK 查询按单字切分（无需空格）；
 * - 头部截断与预览裁剪都不切断 UTF-16 代理对；
 * - 巩固时只对「fact 且无换行」的短事实做有损编码，其余正文原样保留。
 */

/** 回溯预览入参 */
export interface ClipRecallContentInput {
  /** 原始正文 */
  content: string;
  /** 召回查询 */
  query: string;
  /** 预览窗口字符上限 */
  limitChars: number;
}

/** 回溯预览结论 */
export interface ClipRecallContentResult {
  /** 预览文本（含两端省略号） */
  text: string;
  /** 是否裁剪头部 */
  clippedHead: boolean;
  /** 是否裁剪尾部 */
  clippedTail: boolean;
  /** 预览窗口是否命中查询 */
  matched: boolean;
}

/** 巩固证据候选 */
export interface MemoryEvidenceCandidate {
  /** 正文 */
  content: string;
  /** 记忆类型（fact / transcript / ...） */
  memoryType: string;
}

/** 巩固证据编码方式 */
export type MemoryEvidenceEncoding = 'verbatim' | 'encoded' | 'mixed';

/** 查询分词：ASCII 词与单个 CJK 字，去重保序 */
function tokenizeQuery(query: string): string[] {
  const terms: string[] = [];
  const normalized = query.toLowerCase();
  for (const match of normalized.matchAll(/[a-z0-9_]+|[\u4e00-\u9fff]/g)) {
    const term = match[0];
    if (!terms.includes(term)) {
      terms.push(term);
    }
  }
  return terms;
}

/** 码点安全截断下标：截断点落在高代理项之后时回退 1 个码元 */
function safeCut(text: string, cut: number): number {
  if (cut <= 0) {
    return 0;
  }
  const code = text.charCodeAt(cut - 1);
  return code >= 0xd800 && code <= 0xdbff ? cut - 1 : cut;
}

/**
 * 按查询选窗口并居中裁剪正文（无命中回退头部）
 *
 * @param input 正文、查询与窗口上限
 * @returns 预览文本与裁剪标记
 */
export function clipRecallContentAroundQuery(
  input: ClipRecallContentInput,
): ClipRecallContentResult {
  const content = input.content;
  const limit = Math.floor(input.limitChars);
  if (limit <= 0) {
    const nonEmpty = content.length > 0;
    return { text: '', clippedHead: nonEmpty, clippedTail: nonEmpty, matched: false };
  }
  if (content.length <= limit) {
    return { text: content, clippedHead: false, clippedTail: false, matched: false };
  }
  const terms = tokenizeQuery(input.query);
  const lowerContent = content.toLowerCase();
  const maxStart = Math.max(0, content.length - limit);
  let bestStart = 0;
  let bestScore = 0;
  if (terms.length > 0) {
    // info 收集所有查询词组出现位置作为候选窗口中心
    const candidatePositions = new Set<number>();
    for (const term of terms) {
      let from = 0;
      while (from <= content.length) {
        const index = lowerContent.indexOf(term, from);
        if (index < 0) {
          break;
        }
        candidatePositions.add(index);
        from = index + Math.max(1, term.length);
      }
    }
    for (const position of candidatePositions) {
      const start = Math.min(Math.max(0, position - Math.floor(limit / 2)), maxStart);
      const windowText = lowerContent.slice(start, start + limit);
      let score = 0;
      for (const term of terms) {
        if (windowText.includes(term)) {
          score += 1;
        }
      }
      if (score > bestScore) {
        bestScore = score;
        bestStart = start;
      }
    }
  }
  const start = bestScore > 0 ? bestStart : 0;
  const end = Math.min(content.length, start + limit);
  const clippedHead = start > 0;
  const clippedTail = end < content.length;
  const core = content.slice(start, end);
  return {
    text: `${clippedHead ? '…' : ''}${core}${clippedTail ? '…' : ''}`,
    clippedHead,
    clippedTail,
    matched: bestScore > 0,
  };
}

/**
 * 码点安全地截取正文头部
 *
 * @param text 原文
 * @param maxChars 字符上限
 * @returns 头部文本
 */
export function clipTextHeadSafely(text: string, maxChars: number): string {
  const limit = Math.floor(maxChars);
  if (limit >= text.length) {
    return text;
  }
  if (limit <= 0) {
    return '';
  }
  return text.slice(0, safeCut(text, limit));
}

/** 判定候选是否可做无损事实编码（仅 fact 且无换行） */
function isLosslesslyEncodable(candidate: MemoryEvidenceCandidate): boolean {
  return (
    candidate.memoryType === 'fact' &&
    candidate.content.trim().length > 0 &&
    !candidate.content.includes('\n')
  );
}

/**
 * 分类巩固证据的编码方式：全部可编码=encoded，全部保留原文=verbatim，混合=mixed
 *
 * @param candidates 证据候选
 * @returns 编码方式
 */
export function classifyMemoryEvidenceEncoding(
  candidates: readonly MemoryEvidenceCandidate[],
): MemoryEvidenceEncoding {
  if (candidates.length === 0) {
    return 'verbatim';
  }
  let encoded = 0;
  for (const candidate of candidates) {
    if (isLosslesslyEncodable(candidate)) {
      encoded += 1;
    }
  }
  if (encoded === 0) {
    return 'verbatim';
  }
  if (encoded === candidates.length) {
    return 'encoded';
  }
  return 'mixed';
}
