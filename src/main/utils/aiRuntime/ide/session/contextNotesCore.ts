/**
 * 上下文笔记核心：分支级持久笔记的载荷校验、上下文段划分与读取。
 *
 * 口径：
 * - 笔记以 custom 条目落库，载荷携带写入时所在上下文段 id；
 * - 上下文段由 reset_boundary 切分，首个段记为 root；
 * - 当前段笔记与已归档段笔记分开读取，旧段笔记在切换后仍可检索。
 */
import { buildBranch, type SessionEntry } from './sessionEntriesCore';

/** 笔记载荷判别标识 */
export const CONTEXT_NOTES_TYPE = 'context_notes';

/** 笔记正文上限（UTF-8 字节） */
export const MAX_CONTEXT_NOTES_BYTES = 16_384;

/** 根上下文段 id（尚未发生 reset_boundary 时） */
export const ROOT_SEGMENT_ID = 'root';

/** 笔记条目载荷 */
export interface ContextNotesPayload {
  /** 判别标识 */
  type: typeof CONTEXT_NOTES_TYPE;
  /** 载荷版本 */
  version: 1;
  /** 笔记正文 */
  text: string;
  /** 写入时所在上下文段 id */
  segmentId: string;
}

/** 单条笔记修订 */
export interface ContextNotesRevision {
  /** 来源条目 id */
  entryId: string;
  /** 笔记正文 */
  text: string;
  /** 所属上下文段 id */
  segmentId: string;
}

/** 笔记读取结果 */
export interface ContextNotesView {
  /** 当前上下文段 id */
  currentSegmentId: string;
  /** 当前段笔记 */
  current: ContextNotesRevision | null;
  /** 已归档段笔记（按段首次出现顺序） */
  archived: ContextNotesRevision[];
}

/** 判定载荷是否为合法笔记数据 */
function isContextNotesPayload(value: unknown): value is ContextNotesPayload {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  const record = value as Record<string, unknown>;
  if (record.type !== CONTEXT_NOTES_TYPE || record.version !== 1) {
    return false;
  }
  if (typeof record.text !== 'string' || typeof record.segmentId !== 'string') {
    return false;
  }
  return Buffer.byteLength(record.text, 'utf8') <= MAX_CONTEXT_NOTES_BYTES;
}

/** 从会话条目提取合法笔记载荷；非笔记条目返回 null */
export function readContextNotesPayload(entry: SessionEntry): ContextNotesPayload | null {
  if (entry.kind !== 'custom') {
    return null;
  }
  return isContextNotesPayload(entry.data) ? entry.data : null;
}

/** 计算当前分支所在上下文段 id（最近一次 reset_boundary 条目 id） */
export function resolveCurrentSegmentId(entries: readonly SessionEntry[]): string {
  const branch = buildBranch(entries);
  let segmentId = ROOT_SEGMENT_ID;
  for (const entry of branch) {
    if (entry.kind === 'reset_boundary') {
      segmentId = entry.id;
    }
  }
  return segmentId;
}

/**
 * 读取当前分支的笔记视图：当前段取最新修订，已归档段各取最新修订。
 * 条目位置决定所属段，载荷里的 segmentId 仅作文档字段，避免历史写入偏差影响读取。
 */
export function readContextNotes(entries: readonly SessionEntry[]): ContextNotesView {
  const branch = buildBranch(entries);
  let segmentId = ROOT_SEGMENT_ID;
  const latestBySegment = new Map<string, ContextNotesRevision>();
  for (const entry of branch) {
    if (entry.kind === 'reset_boundary') {
      segmentId = entry.id;
      continue;
    }
    const payload = readContextNotesPayload(entry);
    if (!payload) {
      continue;
    }
    latestBySegment.set(segmentId, {
      entryId: entry.id,
      text: payload.text,
      segmentId,
    });
  }
  const current = latestBySegment.get(segmentId) ?? null;
  const archived: ContextNotesRevision[] = [];
  for (const revision of latestBySegment.values()) {
    if (revision.segmentId !== segmentId) {
      archived.push(revision);
    }
  }
  return { currentSegmentId: segmentId, current, archived };
}
