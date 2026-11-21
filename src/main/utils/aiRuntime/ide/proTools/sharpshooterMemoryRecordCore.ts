/**
 * sharpshooterMemoryRecordCore — Sharpshooter 记录构造、合并与匹配
 *
 * 提供相似度、否定判定、冲突强弱比较与标识分配，全部为纯函数。
 */

import {
  compareSharpshooterStrings,
  normalizeSharpshooterConfidence,
  normalizeSharpshooterStringList,
  SHARPSHOOTER_SOURCE_RANK,
  type SharpshooterMemoryCandidate,
  type SharpshooterMemoryRecord,
  type SharpshooterMemorySource,
} from './sharpshooterMemoryTypes';

/** 匹配结果 */
export interface SharpshooterMemoryMatch {
  /** 命中的已有记录 */
  record: SharpshooterMemoryRecord;
  /** 相似度（0~1） */
  similarity: number;
  /** 是否属于冲突 */
  conflict: boolean;
}

/** 匹配阈值 */
export interface SharpshooterMatchOptions {
  /** 合并相似度阈值 */
  mergeThreshold: number;
  /** 冲突相似度阈值 */
  conflictThreshold: number;
}

/** 分词（ASCII 词 + 单个 CJK 字） */
function tokenize(text: string): Set<string> {
  /** 词元集合 */
  const tokens = new Set<string>();
  for (const match of text.toLowerCase().matchAll(/[a-z0-9_]+|[\u4e00-\u9fff]/g)) {
    tokens.add(match[0]);
  }
  return tokens;
}

/** 计算词元 Jaccard 相似度 */
export function sharpshooterMemorySimilarity(left: string, right: string): number {
  /** 左侧词元 */
  const a = tokenize(left);
  /** 右侧词元 */
  const b = tokenize(right);
  if (a.size === 0 || b.size === 0) {
    return 0;
  }
  /** 交集数量 */
  let intersection = 0;
  for (const token of a) {
    if (b.has(token)) {
      intersection += 1;
    }
  }
  /** 并集数量 */
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

/** 判断文本是否含否定语义 */
export function hasSharpshooterNegation(text: string): boolean {
  return /(?:不|没|禁止|拒绝|无需|\bnever\b|\bnot\b|\bno\b|\bwithout\b|\bavoid\b|\bforbidden\b|\bprohibited\b|n't\b)/i.test(
    text,
  );
}

/** 克隆记忆记录 */
export function cloneSharpshooterMemoryRecord(record: SharpshooterMemoryRecord): SharpshooterMemoryRecord {
  return { ...record, tags: [...record.tags], sources: [...record.sources] };
}

/** 按来源优先级排序并去重 */
function sortSources(sources: readonly SharpshooterMemorySource[]): SharpshooterMemorySource[] {
  /** 来源集合 */
  const unique = new Set<SharpshooterMemorySource>(sources);
  return [...unique].sort((left, right) => SHARPSHOOTER_SOURCE_RANK[left] - SHARPSHOOTER_SOURCE_RANK[right]);
}

/** 从候选创建记忆记录 */
export function createSharpshooterMemoryRecord(
  candidate: SharpshooterMemoryCandidate,
  options: { id: string; now: number; status?: SharpshooterMemoryRecord['status'] },
): SharpshooterMemoryRecord {
  return {
    id: options.id,
    dedupeKey: candidate.dedupeKey,
    kind: candidate.kind,
    text: candidate.text,
    source: candidate.source,
    confidence: normalizeSharpshooterConfidence(candidate.confidence),
    tags: normalizeSharpshooterStringList(candidate.tags),
    createdAt: Math.max(0, Math.floor(candidate.createdAt)),
    updatedAt: Math.max(0, Math.floor(options.now)),
    status: options.status ?? 'active',
    sources: [candidate.source],
  };
}

/** 将候选合并进已有记录 */
export function mergeSharpshooterMemoryRecord(
  record: SharpshooterMemoryRecord,
  candidate: SharpshooterMemoryCandidate,
  now: number,
): SharpshooterMemoryRecord {
  /** 候选置信度是否更高 */
  const candidateWins = candidate.confidence > record.confidence;
  return {
    ...record,
    text: candidateWins ? candidate.text : record.text,
    source: candidateWins ? candidate.source : record.source,
    confidence: Math.max(record.confidence, candidate.confidence),
    tags: normalizeSharpshooterStringList([...record.tags, ...candidate.tags]),
    updatedAt: Math.max(record.updatedAt, Math.floor(now)),
    status: 'active',
    sources: sortSources([...record.sources, candidate.source]),
  };
}

/** 合并同一批次的候选 */
export function mergeSharpshooterCandidates(
  existing: SharpshooterMemoryCandidate,
  incoming: SharpshooterMemoryCandidate,
): SharpshooterMemoryCandidate {
  /** 置信度更高的候选 */
  const base = incoming.confidence > existing.confidence ? incoming : existing;
  return {
    ...base,
    confidence: Math.max(existing.confidence, incoming.confidence),
    tags: normalizeSharpshooterStringList([...existing.tags, ...incoming.tags]),
    createdAt: Math.min(existing.createdAt, incoming.createdAt),
  };
}

/** 判断候选在冲突中是否胜出 */
export function candidateWinsSharpshooterConflict(
  candidate: SharpshooterMemoryCandidate,
  record: SharpshooterMemoryRecord,
): boolean {
  if (candidate.confidence !== record.confidence) {
    return candidate.confidence > record.confidence;
  }
  return Math.floor(candidate.createdAt) > record.updatedAt;
}

/** 比较两个匹配的优劣 */
function isBetterMatch(candidate: SharpshooterMemoryMatch, current: SharpshooterMemoryMatch | null): boolean {
  if (!current) {
    return true;
  }
  if (candidate.similarity !== current.similarity) {
    return candidate.similarity > current.similarity;
  }
  return compareSharpshooterStrings(candidate.record.id, current.record.id) < 0;
}

/** 在活跃记录中查找最佳匹配 */
export function findSharpshooterMemoryMatch(
  records: readonly SharpshooterMemoryRecord[],
  candidate: SharpshooterMemoryCandidate,
  options: SharpshooterMatchOptions,
): SharpshooterMemoryMatch | null {
  /** 最佳冲突匹配 */
  let bestConflict: SharpshooterMemoryMatch | null = null;
  /** 最佳重复匹配 */
  let bestDuplicate: SharpshooterMemoryMatch | null = null;
  for (const record of records) {
    if (record.status !== 'active' || record.kind !== candidate.kind) {
      continue;
    }
    if (record.dedupeKey === candidate.dedupeKey) {
      /** 完全相同键的匹配 */
      const exact: SharpshooterMemoryMatch = { record, similarity: 1, conflict: false };
      if (isBetterMatch(exact, bestDuplicate)) {
        bestDuplicate = exact;
      }
      continue;
    }
    /** 文本相似度 */
    const similarity = sharpshooterMemorySimilarity(record.text, candidate.text);
    /** 否定语义是否相反 */
    const polarityDiffers = hasSharpshooterNegation(record.text) !== hasSharpshooterNegation(candidate.text);
    if (similarity >= options.conflictThreshold && polarityDiffers) {
      /** 冲突匹配 */
      const conflict: SharpshooterMemoryMatch = { record, similarity, conflict: true };
      if (isBetterMatch(conflict, bestConflict)) {
        bestConflict = conflict;
      }
      continue;
    }
    if (similarity >= options.mergeThreshold) {
      /** 相似重复匹配 */
      const duplicate: SharpshooterMemoryMatch = { record, similarity, conflict: false };
      if (isBetterMatch(duplicate, bestDuplicate)) {
        bestDuplicate = duplicate;
      }
    }
  }
  return bestConflict ?? bestDuplicate;
}

/** 分配未被占用的标识 */
export function allocateSharpshooterId(base: string, usedIds: Set<string>): string {
  if (!usedIds.has(base)) {
    return base;
  }
  /** 序号 */
  let suffix = 2;
  while (usedIds.has(`${base}-${suffix}`)) {
    suffix += 1;
  }
  return `${base}-${suffix}`;
}
