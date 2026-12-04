/**
 * decisionOutboxSequence — 决策 outbox 发布序纯函数
 *
 * 写入时在队列锁内分配单调递增发布序；同 ts/同 mtime 时按发布序稳定排序；
 * 旧文件无发布序时按 mtime/文件名兼容，越界或非法发布序安全回退为无发布序。
 */

import type { DecisionDelta } from './decisionDeltaCore';

/** 发布序上界（安全整数） */
export const DECISION_OUTBOX_SEQUENCE_MAX = Number.MAX_SAFE_INTEGER;

/** 发布序是否合法：非负安全整数 */
export function isDecisionSequence(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

/** 发布序排序引用 */
export interface DecisionPublicationRef {
  /** 决策发布序（旧文件无） */
  sequence?: number;
  /** 决策时间戳 */
  ts: number;
  /** 承载文件 mtime */
  published: number;
  /** 承载文件路径（最终兜底） */
  file: string;
}

/** 发布序比较：旧文件优先，其次发布序、mtime、文件名、ts */
export function compareDecisionPublication(
  a: DecisionPublicationRef,
  b: DecisionPublicationRef,
): number {
  const bySequence = (a.sequence ?? -1) - (b.sequence ?? -1);
  if (bySequence !== 0) {
    return bySequence;
  }
  if (a.published !== b.published) {
    return a.published - b.published;
  }
  if (a.file !== b.file) {
    return a.file < b.file ? -1 : 1;
  }
  return a.ts - b.ts;
}

/** 下一个发布序：现有最大合法发布序 + 1（无合法发布序时为 0） */
export function nextDecisionSequence(deltas: readonly DecisionDelta[]): number {
  let next = 0;
  for (const delta of deltas) {
    if (isDecisionSequence(delta.sequence) && delta.sequence >= next) {
      next = delta.sequence + 1;
    }
  }
  return next;
}

/** 从 start 分配 count 个连续发布序；越界返回 null 由调用方拒绝写入 */
export function allocateDecisionSequences(start: number, count: number): number[] | null {
  if (count <= 0) {
    return [];
  }
  if (!isDecisionSequence(start) || start > DECISION_OUTBOX_SEQUENCE_MAX - (count - 1)) {
    return null;
  }
  const sequences: number[] = [];
  for (let index = 0; index < count; index += 1) {
    sequences.push(start + index);
  }
  return sequences;
}

/** 发布序排序条目（携带承载文件与 mtime） */
export interface DecisionPublicationEntry {
  /** 决策内容 */
  delta: DecisionDelta;
  /** 承载文件绝对路径 */
  file: string;
  /** 承载文件 mtime */
  published: number;
}

/** 按发布序稳定排序（不修改入参） */
export function sortDecisionByPublication(
  entries: readonly DecisionPublicationEntry[],
): DecisionPublicationEntry[] {
  return [...entries].sort((a, b) =>
    compareDecisionPublication(
      { sequence: a.delta.sequence, ts: a.delta.ts, published: a.published, file: a.file },
      { sequence: b.delta.sequence, ts: b.delta.ts, published: b.published, file: b.file },
    ),
  );
}
