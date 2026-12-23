/**
 * 会话归档筛选：三态解析、过滤与窗口级持久化。
 */

import type { ThreadInfo } from '../types/threadTypes';

/** 归档会话的三态显隐。 */
export type SessionArchiveFilter = 'default' | 'show' | 'only';

/** 当前窗口保存归档筛选的存储键。 */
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

/** 可注入的本地存储读取接口。 */
export type SessionArchiveFilterStorage = Pick<Storage, 'getItem'>;

/**
 * 读取当前窗口保存的归档筛选；存储不可用或值非法时回落默认值。
 * @param storage 可选的存储实现
 * @returns 解析后的筛选状态
 */
export function readSessionArchiveFilter(
  storage: SessionArchiveFilterStorage | undefined = typeof window === 'undefined' ? undefined : window.localStorage,
): SessionArchiveFilter {
  try {
    return parseSessionArchiveFilter(storage?.getItem(SESSION_ARCHIVE_FILTER_STORAGE_KEY));
  } catch {
    return 'default';
  }
}

/**
 * 写入归档筛选；存储异常时静默保留内存态。
 * @param filter 待保存的筛选状态
 * @param storage 可选的存储实现
 */
export function writeSessionArchiveFilter(
  filter: SessionArchiveFilter,
  storage: Pick<Storage, 'setItem'> | undefined = typeof window === 'undefined' ? undefined : window.localStorage,
): void {
  try {
    storage?.setItem(SESSION_ARCHIVE_FILTER_STORAGE_KEY, filter);
  } catch {
    // 本地存储不可用时只保留当前窗口内存状态。
  }
}
