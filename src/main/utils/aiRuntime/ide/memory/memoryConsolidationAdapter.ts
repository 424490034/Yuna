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

/** 合并后正文最大长度（字符） */
const MERGED_CONTENT_MAX_CHARS = 4000;

/**
 * 合并正文（去重行，保留先出现顺序）
 *
 * @param primary 保留条目正文
 * @param absorbed 被归并条目正文
 * @returns 合并正文
 */
function mergeContent(primary: string, absorbed: readonly string[]): string {
  const seen = new Set<string>();
  const lines: string[] = [];
  for (const source of [primary, ...absorbed]) {
    for (const raw of source.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || seen.has(line)) {
        continue;
      }
      seen.add(line);
      lines.push(line);
    }
  }
  return lines.join('\n').slice(0, MERGED_CONTENT_MAX_CHARS);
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
  // info 被归并条目按存活条目聚合：正文与分类写回存活条目，避免合并只留最长一条
  const absorbedBySurvivor = new Map<string, number[]>();
  for (const record of result.merged) {
    const survivorId = record.into.id;
    const bucket = absorbedBySurvivor.get(survivorId) ?? [];
    for (const fromId of record.fromIds) {
      if (fromId === survivorId) {
        continue;
      }
      const index = Number(fromId.replace(/^note-/, ''));
      if (Number.isInteger(index) && notes[index]) {
        bucket.push(index);
      }
    }
    absorbedBySurvivor.set(survivorId, bucket);
  }
  return {
    notes: notes
      .map((note, index) => {
        const id = `note-${index}`;
        if (!keptIds.has(id)) {
          return null;
        }
        const absorbed = absorbedBySurvivor.get(id);
        if (!absorbed || absorbed.length === 0) {
          return note;
        }
        const mergedContent = mergeContent(
          note.content,
          absorbed.map((absorbedIndex) => notes[absorbedIndex].content),
        );
        const category =
          note.category ??
          absorbed.map((absorbedIndex) => notes[absorbedIndex].category).find(Boolean);
        return {
          ...note,
          content: mergedContent,
          ...(category ? { category } : {}),
        };
      })
      .filter((note): note is MemoryNoteInput => note !== null),
    result,
  };
}
