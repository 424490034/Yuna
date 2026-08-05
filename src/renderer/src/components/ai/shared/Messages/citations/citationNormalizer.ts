// info citationNormalizer — 引用数据规范化工具
// info 将 CitationPart 和知识库结果统一为 NormalizedCitation 格式

import type { CitationPart } from '../../types/parts';
import type { NormalizedCitation, CitationSourceType } from './types';

/**
 * 将 CitationPart 数组规范化为 NormalizedCitation 数组。
 * 过滤空引用、分配索引、标记来源类型。
 */
export function normalizeCitations(
  citationParts: CitationPart[],
  sourceType: CitationSourceType = 'conversation',
): NormalizedCitation[] {
  // info 过滤空引用（data 载荷无 title/url/content 时剔除）
  const valid = citationParts.filter((c) => c.data.title || c.data.url || c.data.content);

  return valid.map((part, idx) => ({
    index: idx + 1,
    title: part.data.title || part.data.url || '未命名来源',
    url: part.data.url,
    content: part.data.content,
    sourceType,
  }));
}

/**
 * 引用去重。
 * 有 URL 时按 URL 去重，无 URL 时按 title 去重。
 * 去重后重新分配连续索引。
 */
export function deduplicateCitations(
  citations: NormalizedCitation[],
): NormalizedCitation[] {
  const seen = new Set<string>();
  const result: NormalizedCitation[] = [];

  for (const citation of citations) {
    const key = citation.url || citation.title;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({ ...citation });
  }

  // info 重新分配连续索引
  return result.map((citation, idx) => ({
    ...citation,
    index: idx + 1,
  }));
}

/**
 * 将 CitationPart 数组完全规范化（规范化 + 去重）。
 */
export function normalizeAndDeduplicate(
  citationParts: CitationPart[],
  sourceType: CitationSourceType = 'conversation',
): NormalizedCitation[] {
  const normalized = normalizeCitations(citationParts, sourceType);
  return deduplicateCitations(normalized);
}