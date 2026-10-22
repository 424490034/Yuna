/**
 * 压缩切点计算
 *
 * 口径：
 * - 从历史尾部向前累计 token，直到超过「保留最近 token」预算；
 * - 切点落在**轮次起点**（连续的尾部消息中第一条 `user` 消息处），保证保留一个完整轮次；
 * - 返回首个保留条目 id，供压缩记录引用；无法切分时返回 0（全部保留）。
 */
import type { ContextEntry } from './types';

/** 切点输入 */
export interface CutPointInput {
  /** 条目序列（时间正序） */
  entries: readonly ContextEntry[];
  /** 保留最近消息的 token 预算 */
  keepRecentTokens: number;
  /** 单条条目 token 估算（缺省按正文 4 字符 ≈ 1 token） */
  estimateTokens?: (entry: ContextEntry) => number;
}

/** 切点结论 */
export interface CutPointResult {
  /** 首个保留条目的下标（等于条目数表示全部压缩） */
  cutIndex: number;
  /** 保留段累计 token */
  accumulatedTokens: number;
  /** 首个保留条目 id（无保留段时缺省） */
  firstKeptEntryId?: string;
}

/** 默认估算（正文 4 字符 ≈ 1 token） */
function defaultEstimateTokens(entry: ContextEntry): number {
  if (entry.kind === 'message' || entry.kind === 'custom_message') {
    return Math.ceil(entry.content.length / 4);
  }
  return 0;
}

/** 判定条目是否为轮次起点（用户消息） */
function isTurnStart(entry: ContextEntry): boolean {
  return entry.kind === 'message' && entry.role === 'user';
}

/**
 * 计算压缩切点
 *
 * @param input 切点输入
 * @returns 切点结论
 */
export function findCutPoint(input: CutPointInput): CutPointResult {
  const estimate = input.estimateTokens ?? defaultEstimateTokens;
  const total = input.entries.length;
  if (total === 0) {
    return { cutIndex: 0, accumulatedTokens: 0 };
  }
  if (input.keepRecentTokens <= 0) {
    return { cutIndex: total, accumulatedTokens: 0 };
  }

  let accumulated = 0;
  // info 从尾部向前累计；遇到轮次起点且已超预算时，切点即该轮起点
  for (let index = total - 1; index >= 0; index -= 1) {
    const entry = input.entries[index];
    accumulated += estimate(entry);
    if (accumulated <= input.keepRecentTokens) {
      continue;
    }
    // info 超预算：从当前位置向后找最近的轮次起点（含自身）
    let cutIndex = index;
    while (cutIndex < total && !isTurnStart(input.entries[cutIndex])) {
      cutIndex += 1;
    }
    if (cutIndex >= total) {
      // info 尾部没有轮次起点：退回当前位置，保证至少保留一条
      cutIndex = Math.min(index + 1, total);
    }
    const firstKept = input.entries[cutIndex];
    return {
      cutIndex,
      accumulatedTokens: accumulated,
      ...(firstKept ? { firstKeptEntryId: firstKept.id } : {}),
    };
  }
  // info 全部历史都在预算内：不压缩
  return { cutIndex: 0, accumulatedTokens: accumulated };
}
