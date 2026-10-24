/**
 * 记忆巩固
 *
 * 口径：
 * - 抽取候选记忆 → 归并相似项 → 去重 → 按配额裁剪 → 来源可信度降权；
 * - 相似度用词元 Jaccard（零依赖、可解释）；
 * - 可信度 = 来源权重 × 置信度 × 时间衰减，低可信度条目直接丢弃；
 * - 所有丢弃项都给出原因码，便于观测与复盘。
 */

/** 记忆来源 */
export type MemorySource = 'user' | 'assistant' | 'tool' | 'session';

/** 候选记忆 */
export interface MemoryCandidate {
  /** 唯一 id */
  id: string;
  /** 正文 */
  text: string;
  /** 来源 */
  source: MemorySource;
  /** 创建时间（毫秒） */
  createdAt: number;
  /** 置信度（0~1，缺省 0.5） */
  confidence?: number;
  /** 标签 */
  tags?: readonly string[];
}

/** 归并记录 */
export interface MemoryMergeRecord {
  /** 被归并的 id */
  fromIds: string[];
  /** 归并后的条目 */
  into: MemoryCandidate;
}

/** 丢弃记录 */
export interface MemoryDropRecord {
  /** 被丢弃的 id */
  id: string;
  /** 原因 */
  reason: 'duplicate' | 'low-confidence' | 'quota';
}

/** 巩固结论 */
export interface ConsolidationResult {
  /** 保留条目（按可信度降序） */
  kept: MemoryCandidate[];
  /** 归并记录 */
  merged: MemoryMergeRecord[];
  /** 丢弃记录 */
  dropped: MemoryDropRecord[];
}

/** 巩固选项 */
export interface ConsolidationOptions {
  /** 保留配额（缺省 200） */
  quota?: number;
  /** 归并相似度阈值（缺省 0.85） */
  mergeThreshold?: number;
  /** 低可信度阈值（缺省 0.15） */
  minTrust?: number;
  /** 当前时间（毫秒） */
  now?: number;
  /** 时间衰减半衰期（毫秒，缺省 30 天） */
  halfLifeMs?: number;
}

/** 来源权重 */
const SOURCE_WEIGHT: Record<MemorySource, number> = {
  user: 1,
  assistant: 0.8,
  tool: 0.6,
  session: 0.5,
};

/** 分词（ASCII 词 + 单个 CJK 字，去停用符号） */
function tokenize(text: string): Set<string> {
  const tokens = new Set<string>();
  const normalized = text.toLowerCase();
  for (const match of normalized.matchAll(/[a-z0-9_]+|[\u4e00-\u9fff]/g)) {
    tokens.add(match[0]);
  }
  return tokens;
}

/**
 * 计算两段文本的相似度（词元 Jaccard）
 *
 * @param left 文本 A
 * @param right 文本 B
 * @returns 相似度（0~1）
 */
export function memorySimilarity(left: string, right: string): number {
  const a = tokenize(left);
  const b = tokenize(right);
  if (a.size === 0 || b.size === 0) {
    return 0;
  }
  let intersection = 0;
  for (const token of a) {
    if (b.has(token)) {
      intersection += 1;
    }
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

/**
 * 计算条目可信度（来源权重 × 置信度 × 时间衰减）
 *
 * @param candidate 候选记忆
 * @param options 选项
 * @returns 可信度（0~1）
 */
export function trustWeight(candidate: MemoryCandidate, options: ConsolidationOptions = {}): number {
  const now = options.now ?? Date.now();
  const halfLife = Math.max(1, options.halfLifeMs ?? 30 * 24 * 60 * 60 * 1000);
  const age = Math.max(0, now - candidate.createdAt);
  const decay = 0.5 ** (age / halfLife);
  const confidence = Math.min(1, Math.max(0, candidate.confidence ?? 0.5));
  return SOURCE_WEIGHT[candidate.source] * confidence * decay;
}

/** 合并候选（保留更长正文、取最大置信度、标签并集；以置信度更高者为基） */
/** 归并后正文最大长度（字符；防合并长文撑爆记忆文件） */
const MERGED_TEXT_MAX_CHARS = 4000;

/**
 * 合并两段记忆正文（去重行，保留先出现顺序）
 *
 * @param primary 主条目正文
 * @param other 被归并条目正文
 * @returns 合并正文
 */
function unionMemoryText(primary: string, other: string): string {
  const seen = new Set<string>();
  const lines: string[] = [];
  for (const source of [primary, other]) {
    for (const raw of source.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || seen.has(line)) {
        continue;
      }
      seen.add(line);
      lines.push(line);
    }
  }
  return lines.join('\n').slice(0, MERGED_TEXT_MAX_CHARS);
}

function mergePair(primary: MemoryCandidate, other: MemoryCandidate): MemoryCandidate {
  const base = (other.confidence ?? 0.5) > (primary.confidence ?? 0.5) ? other : primary;
  const text = unionMemoryText(primary.text, other.text);
  const tags = [...new Set([...(primary.tags ?? []), ...(other.tags ?? [])])];
  return {
    ...base,
    text,
    confidence: Math.max(primary.confidence ?? 0.5, other.confidence ?? 0.5),
    ...(tags.length > 0 ? { tags } : {}),
  };
}

/**
 * 巩固记忆候选
 *
 * @param candidates 候选记忆
 * @param options 选项
 * @returns 巩固结论
 */
export function consolidateMemories(
  candidates: readonly MemoryCandidate[],
  options: ConsolidationOptions = {},
): ConsolidationResult {
  const quota = Math.max(1, options.quota ?? 200);
  const threshold = Math.min(1, Math.max(0, options.mergeThreshold ?? 0.85));
  const minTrust = Math.max(0, options.minTrust ?? 0.15);
  const merged: MemoryMergeRecord[] = [];
  const dropped: MemoryDropRecord[] = [];

  // info 1. 低可信度先丢弃
  const viable: MemoryCandidate[] = [];
  for (const candidate of candidates) {
    if (!candidate.text.trim()) {
      dropped.push({ id: candidate.id, reason: 'low-confidence' });
      continue;
    }
    if (trustWeight(candidate, options) < minTrust) {
      dropped.push({ id: candidate.id, reason: 'low-confidence' });
      continue;
    }
    viable.push(candidate);
  }

  // info 2. 归并相似项（与已保留条目比较，命中即合并）
  const mergedBuckets: MemoryCandidate[] = [];
  for (const candidate of viable) {
    let targetIndex = -1;
    let bestSimilarity = 0;
    for (let index = 0; index < mergedBuckets.length; index += 1) {
      const similarity = memorySimilarity(mergedBuckets[index].text, candidate.text);
      if (similarity >= threshold && similarity > bestSimilarity) {
        bestSimilarity = similarity;
        targetIndex = index;
      }
    }
    if (targetIndex >= 0) {
      const primary = mergedBuckets[targetIndex];
      mergedBuckets[targetIndex] = mergePair(primary, candidate);
      merged.push({ fromIds: [primary.id, candidate.id], into: mergedBuckets[targetIndex] });
      continue;
    }
    mergedBuckets.push(candidate);
  }

  // info 3. 去重（合并后正文完全相同的只留可信度最高者）
  const byText = new Map<string, MemoryCandidate>();
  for (const candidate of mergedBuckets) {
    const key = candidate.text.trim();
    const existing = byText.get(key);
    if (!existing) {
      byText.set(key, candidate);
      continue;
    }
    const keep = trustWeight(candidate, options) > trustWeight(existing, options) ? candidate : existing;
    const drop = keep === candidate ? existing : candidate;
    byText.set(key, keep);
    dropped.push({ id: drop.id, reason: 'duplicate' });
  }

  // info 4. 配额裁剪（按可信度降序保留）
  const ranked = [...byText.values()].sort(
    (left, right) => trustWeight(right, options) - trustWeight(left, options),
  );
  const kept = ranked.slice(0, quota);
  for (const extra of ranked.slice(quota)) {
    dropped.push({ id: extra.id, reason: 'quota' });
  }

  return { kept, merged, dropped };
}
