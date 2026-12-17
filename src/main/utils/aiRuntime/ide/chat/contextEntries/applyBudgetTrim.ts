/**
 * 预算裁剪写入路径（追加式）
 *
 * 口径：裁剪只**追加**一条裁剪记录（目标 / 释放量 / 占位），
 * 被裁剪条目在存储层保留，发送视图里由占位文案替代。
 */
import {
  CONTEXT_ENTRY_VERSION,
  type BudgetTrimContextEntry,
  type BudgetTrimReplacement,
  type ContextEntry,
} from './types';
// info 默认 token 估算委托共享核心：CJK 按 1 token/字，避免纯 chars/4 低估 4 倍
import { estimateTextTokens } from '../../../../../../shared/ai/tokenCore';

/** 预算裁剪默认占位文案 */
export const BUDGET_TRIM_PLACEHOLDER = '[工具结果已裁剪]';

/** 默认最小释放量（释放不足该值不裁剪） */
const DEFAULT_MIN_FREED_TOKENS = 1;

/** 预算裁剪写入入参 */
export interface ApplyBudgetTrimInput {
  /** 现有条目序列（不被修改） */
  entries: readonly ContextEntry[];
  /** 裁剪目标 token 上限 */
  targetTokens: number;
  /** 候选条目 id（按裁剪顺序，从旧到新） */
  candidateEntryIds: readonly string[];
  /** 各候选条目的 token 估算 */
  estimateTokens?: (entry: ContextEntry) => number;
  /** 最小释放量（不足则不裁剪） */
  minFreedTokens?: number;
  /** 占位文案（缺省用 {@link BUDGET_TRIM_PLACEHOLDER}） */
  placeholder?: string;
  /** 新条目 id 生成器（可注入，便于测试确定性） */
  createId?: () => string;
  /** 新条目时间戳（可注入） */
  now?: number;
  /** 父条目 id（缺省取末条） */
  parentId?: string | null;
}

/** 预算裁剪写入结果 */
export interface ApplyBudgetTrimResult {
  /** 追加裁剪记录后的条目序列（跳过时为原序列的副本） */
  entries: ContextEntry[];
  /** 本次追加的裁剪条目（跳过时为 null） */
  trimEntry: BudgetTrimContextEntry | null;
  /** 实际被裁剪的条目 id（按裁剪顺序） */
  trimmedEntryIds: string[];
  /** 释放的 token 数（跳过时为 0） */
  freedTokens: number;
  /** 是否放弃裁剪（无释放需求或释放量不足） */
  skipped: boolean;
}

/** 本模块内条目 id 序号（同一毫秒内多次生成不重复） */
let entryIdSequence = 0;

/**
 * 生成裁剪条目 id（时间戳 + 递增序号）
 *
 * @param timestamp 条目时间戳
 * @returns 形如 `btrim_<timestamp>_<seq>` 的条目 id
 */
function createLocalEntryId(timestamp: number): string {
  entryIdSequence += 1;
  return `btrim_${timestamp}_${entryIdSequence}`;
}

/**
 * 默认 token 估算（正文按字符数折算，非消息条目记 0）
 *
 * @param entry 条目
 * @returns 估算 token 数
 */
function defaultEstimateTokens(entry: ContextEntry): number {
  if (entry.kind === 'message' || entry.kind === 'custom_message') {
    return estimateTextTokens(entry.content);
  }
  return 0;
}

/**
 * 解析父条目 id
 *
 * @param entries 条目序列
 * @param parentId 显式父条目 id（未传为 undefined）
 * @returns 父条目 id；缺省取末条条目 id，空序列为 null
 */
function resolveParentId(entries: readonly ContextEntry[], parentId?: string | null): string | null {
  if (parentId !== undefined) {
    return parentId;
  }
  if (entries.length === 0) {
    return null;
  }
  return entries[entries.length - 1].id;
}

/**
 * 构造预算裁剪记录（不改动条目序列）
 *
 * 供「旧路径已发生裁剪」的记账场景复用：记录形状与追加式写入完全一致。
 *
 * @param entries 当前条目序列（用于解析父条目 id）
 * @param input 记录事实
 * @returns 裁剪条目
 */
export function createBudgetTrimEntry(
  entries: readonly ContextEntry[],
  input: {
    targetTokens: number;
    freedTokens: number;
    trimmedEntryIds: readonly string[];
    placeholder?: string;
    /** 单条工具结果精确替换列表（缺省仅用 placeholder） */
    replacements?: readonly BudgetTrimReplacement[];
    createId?: () => string;
    now?: number;
    parentId?: string | null;
  },
): BudgetTrimContextEntry {
  const timestamp = input.now ?? Date.now();
  const createId = input.createId ?? (() => createLocalEntryId(timestamp));
  return {
    id: createId(),
    parentId: resolveParentId(entries, input.parentId),
    timestamp,
    version: CONTEXT_ENTRY_VERSION,
    kind: 'budget_trim',
    targetTokens: input.targetTokens,
    freedTokens: input.freedTokens,
    trimmedEntryIds: [...input.trimmedEntryIds],
    placeholder: input.placeholder ?? BUDGET_TRIM_PLACEHOLDER,
    ...(input.replacements && input.replacements.length > 0
      ? {
          replacements: input.replacements.map((item) => ({
            toolCallId: item.toolCallId,
            output: item.output,
          })),
        }
      : {}),
  };
}

/**
 * 追加预算裁剪记录（不删除任何原条目）
 *
 * @param input 裁剪写入入参
 * @returns 追加后的条目序列与裁剪条目
 */
export function applyBudgetTrim(input: ApplyBudgetTrimInput): ApplyBudgetTrimResult {
  const entries = input.entries;
  const estimate = input.estimateTokens ?? defaultEstimateTokens;
  const minFreedTokens = input.minFreedTokens ?? DEFAULT_MIN_FREED_TOKENS;
  const timestamp = input.now ?? Date.now();
  const createId = input.createId ?? (() => createLocalEntryId(timestamp));

  // 建立 id → 条目索引（候选 id 不存在时直接跳过）
  const entryIndex = new Map<string, ContextEntry>();
  for (const entry of entries) {
    entryIndex.set(entry.id, entry);
  }

  // 当前总量与释放需求（总量不足目标上限时无需裁剪）
  let currentTokens = 0;
  for (const entry of entries) {
    currentTokens += estimate(entry);
  }
  const requiredTokens = currentTokens - input.targetTokens;
  if (requiredTokens <= 0) {
    return { entries: [...entries], trimEntry: null, trimmedEntryIds: [], freedTokens: 0, skipped: true };
  }

  // 按候选顺序累计释放量，直到达到释放需求
  const trimmedEntryIds: string[] = [];
  let freedTokens = 0;
  for (const candidateId of input.candidateEntryIds) {
    if (freedTokens >= requiredTokens) {
      break;
    }
    const entry = entryIndex.get(candidateId);
    if (!entry) {
      continue;
    }
    trimmedEntryIds.push(candidateId);
    freedTokens += estimate(entry);
  }

  // 释放量不足最小释放量：放弃裁剪，条目原样返回
  if (freedTokens < minFreedTokens) {
    return { entries: [...entries], trimEntry: null, trimmedEntryIds: [], freedTokens: 0, skipped: true };
  }

  const trimEntry: BudgetTrimContextEntry = createBudgetTrimEntry(entries, {
    targetTokens: input.targetTokens,
    freedTokens,
    trimmedEntryIds,
    ...(input.placeholder ? { placeholder: input.placeholder } : {}),
    createId,
    now: timestamp,
    ...(input.parentId === undefined ? {} : { parentId: input.parentId }),
  });
  return {
    entries: [...entries, trimEntry],
    trimEntry,
    trimmedEntryIds: [...trimmedEntryIds],
    freedTokens,
    skipped: false,
  };
}
