/**
 * sharpshooterExtractCore — Sharpshooter 规则抽取核心
 *
 * 从文本中按关键词规则抽取偏好、决策、约束、事实四类候选记忆；
 * 全流程纯函数，不访问网络或模型，输出按固定顺序裁剪。
 */

import {
  classifySharpshooterUnit,
  splitSharpshooterTextUnits,
} from './sharpshooterExtractRulesCore';
import {
  compareSharpshooterStrings,
  normalizeSharpshooterConfidence,
  normalizeSharpshooterStringList,
  normalizeSharpshooterText,
  SHARPSHOOTER_KIND_RANK,
  type SharpshooterMemoryCandidate,
  type SharpshooterMemoryKind,
  type SharpshooterMemorySource,
} from './sharpshooterMemoryTypes';

/** 默认候选上限 */
const DEFAULT_MAX_CANDIDATES = 20;

/** 候选上限硬值 */
const HARD_MAX_CANDIDATES = 100;

/** 默认单条正文上限 */
const DEFAULT_MAX_TEXT_LENGTH = 320;

/** 单条正文上限硬值 */
const HARD_MAX_TEXT_LENGTH = 2000;

/** 默认最低置信度 */
const DEFAULT_MIN_CONFIDENCE = 0.35;

/** 抽取选项 */
export interface SharpshooterExtractOptions {
  /** 来源（缺省 user） */
  source?: SharpshooterMemorySource;
  /** 当前时间（毫秒） */
  now?: number;
  /** 候选上限 */
  maxCandidates?: number;
  /** 单条正文上限 */
  maxTextLength?: number;
  /** 最低置信度 */
  minConfidence?: number;
}

/** 抽取结果 */
export interface SharpshooterExtractResult {
  /** 候选记忆（确定性排序） */
  candidates: SharpshooterMemoryCandidate[];
  /** 被丢弃数量（重复与超限） */
  dropped: number;
  /** 是否因上限截断 */
  truncated: boolean;
}

/** 规范化文本并生成去重键 */
export function buildSharpshooterDedupeKey(kind: SharpshooterMemoryKind, text: string): string {
  /** 归一化并保留字母数字的正文 */
  const normalized = normalizeSharpshooterText(text)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
  return `${kind}:${normalized}`;
}

/** 计算稳定短哈希 */
function hashSharpshooterText(value: string): string {
  /** FNV-1a 32 位哈希 */
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/** 构造候选标识 */
function buildCandidateId(kind: SharpshooterMemoryKind, dedupeKey: string): string {
  return `sharpshooter-${kind}-${hashSharpshooterText(dedupeKey)}`;
}

/** 合并同一去重键的候选 */
function mergeCandidates(
  existing: SharpshooterMemoryCandidate,
  incoming: SharpshooterMemoryCandidate,
): SharpshooterMemoryCandidate {
  /** 置信度更高的候选 */
  const base = incoming.confidence > existing.confidence ? incoming : existing;
  return {
    ...base,
    confidence: Math.max(existing.confidence, incoming.confidence),
    tags: normalizeSharpshooterStringList([...existing.tags, ...incoming.tags]),
  };
}

/** 候选排序：类别、置信度、去重键 */
function compareCandidates(left: SharpshooterMemoryCandidate, right: SharpshooterMemoryCandidate): number {
  /** 类别差 */
  const kindDiff = SHARPSHOOTER_KIND_RANK[left.kind] - SHARPSHOOTER_KIND_RANK[right.kind];
  if (kindDiff !== 0) {
    return kindDiff;
  }
  if (left.confidence !== right.confidence) {
    return right.confidence - left.confidence;
  }
  return compareSharpshooterStrings(left.dedupeKey, right.dedupeKey);
}

/** 从文本抽取候选记忆 */
export function extractSharpshooterMemories(
  text: string,
  options: SharpshooterExtractOptions = {},
): SharpshooterExtractResult {
  /** 来源 */
  const source = options.source ?? 'user';
  /** 当前时间 */
  const now =
    typeof options.now === 'number' && Number.isFinite(options.now) ? Math.max(0, Math.floor(options.now)) : Date.now();
  /** 候选上限 */
  const maxCandidates = Math.min(
    HARD_MAX_CANDIDATES,
    Math.max(1, Math.floor(options.maxCandidates ?? DEFAULT_MAX_CANDIDATES)),
  );
  /** 单条正文上限 */
  const maxTextLength = Math.min(
    HARD_MAX_TEXT_LENGTH,
    Math.max(40, Math.floor(options.maxTextLength ?? DEFAULT_MAX_TEXT_LENGTH)),
  );
  /** 最低置信度 */
  const minConfidence = normalizeSharpshooterConfidence(options.minConfidence, DEFAULT_MIN_CONFIDENCE);
  /** 候选去重表 */
  const byKey = new Map<string, SharpshooterMemoryCandidate>();
  /** 丢弃计数 */
  let dropped = 0;
  for (const unit of splitSharpshooterTextUnits(text, maxTextLength)) {
    /** 分类结论 */
    const classified = classifySharpshooterUnit(unit, minConfidence);
    if (!classified) {
      continue;
    }
    /** 去重键 */
    const dedupeKey = buildSharpshooterDedupeKey(classified.kind, unit);
    /** 新候选 */
    const candidate: SharpshooterMemoryCandidate = {
      id: buildCandidateId(classified.kind, dedupeKey),
      dedupeKey,
      kind: classified.kind,
      text: unit,
      source,
      confidence: classified.confidence,
      tags: normalizeSharpshooterStringList([classified.kind, classified.tag]),
      createdAt: now,
    };
    /** 已存在的同键候选 */
    const existing = byKey.get(dedupeKey);
    if (existing) {
      byKey.set(dedupeKey, mergeCandidates(existing, candidate));
      dropped += 1;
      continue;
    }
    byKey.set(dedupeKey, candidate);
  }
  /** 排序后的全部候选 */
  const ordered = [...byKey.values()].sort(compareCandidates);
  /** 是否超限 */
  const truncated = ordered.length > maxCandidates;
  /** 最终候选 */
  const candidates = ordered.slice(0, maxCandidates);
  if (truncated) {
    dropped += ordered.length - maxCandidates;
  }
  return { candidates, dropped, truncated };
}
