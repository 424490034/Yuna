/**
 * 会话归档筛选：三态解析与过滤。
 */

import type { ThreadInfo } from '../../../../../agent-chat/src/types/threadTypes';

/** 归档会话的三态显隐。 */
export type SessionArchiveFilter = 'default' | 'show' | 'only';

/** IDE 偏好存储中的归档筛选键。 */
export const SESSION_ARCHIVE_FILTER_STORAGE_KEY = 'yuna.sessionArchiveFilter.v1';

/**
 * 把未知值解析为合法筛选状态，无效值回落到隐藏归档。
 * @param value 读取到的原始值
 * @returns 合法筛选状态
 */
export function parseSessionArchiveFilter(value: unknown): SessionArchiveFilter {
  return value === 'show' || value === 'only' ? value : 'default';
}

/**
 * 按归档筛选保留原有顺序过滤会话。
 * @param rows 会话序列
 * @param archivedIds 当前归档集合
 * @param filter 显隐状态
 * @returns 过滤后的会话序列
 */
export function filterThreadRowsByArchive<T extends Pick<ThreadInfo, 'id'>>(
  rows: readonly T[],
  archivedIds: ReadonlySet<string>,
  filter: SessionArchiveFilter,
): T[] {
  if (filter === 'show') {
    return [...rows];
  }
  return rows.filter((row) => (filter === 'only' ? archivedIds.has(row.id) : !archivedIds.has(row.id)));
}
