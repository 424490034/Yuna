/**
 * 记忆抽取结果巩固适配
 *
 * 口径：
 * - 把抽取条目映射为巩固候选（来源权重与置信度按记忆类型推导）；
 * - 归并重复条目、按配额裁剪，保留原条目对象供写盘；
 * - 合并条目沿用存活候选 id 对应的原条目，避免丢失写盘所需的标题/分类字段。
 */

import {
  consolidateMemories,
  type ConsolidationOptions,
  type ConsolidationResult,
  type MemoryCandidate,
  type MemorySource,
} from './memoryConsolidationCore';
import type { MemoryNoteInput } from './memdir';

/** 抽取类型 → 巩固来源 */
const TYPE_TO_SOURCE: Record<string, MemorySource> = {
  user: 'user',
  feedback: 'user',
  project: 'session',
  reference: 'tool',
  session: 'session',
};

/** 巩固结论（含保留的原始条目） */
export interface ConsolidatedMemoryNotes {
  /** 保留的抽取条目（保持原顺序） */
  notes: MemoryNoteInput[];
  /** 巩固明细 */
  result: ConsolidationResult;
}

/**
 * 巩固一批抽取条目
 *
 * @param notes 抽取条目
 * @param options 巩固选项（缺省配额 5、相似度阈值 0.9）
 * @returns 保留条目与巩固明细
 */
export function consolidateExtractedNotes(
  notes: readonly MemoryNoteInput[],
  options: ConsolidationOptions = {},
): ConsolidatedMemoryNotes {
  const now = options.now ?? Date.now();
  const candidates: MemoryCandidate[] = notes.map((note, index) => {
    const source = TYPE_TO_SOURCE[note.type ?? ''] ?? 'assistant';
    return {
      id: `note-${index}`,
      text: `${note.title}\n${note.description}\n${note.content}`,
      source,
      createdAt: now,
      confidence: source === 'user' ? 0.9 : 0.6,
      ...(note.category ? { tags: [note.category] } : {}),
    };
  });
  const result = consolidateMemories(candidates, {
    quota: 5,
    mergeThreshold: 0.9,
    ...options,
  });
  const keptIds = new Set(result.kept.map((candidate) => candidate.id));
  return {
    notes: notes.filter((_, index) => keptIds.has(`note-${index}`)),
    result,
  };
}
