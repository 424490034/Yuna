/**
 * sessionPinCore — 会话置顶列表的纯逻辑（无 IO）。
 * 置顶只影响会话列表展示顺序，不改变会话自身更新时间与排序依据。
 */

/** 单次最多保留的置顶会话数 */
export const MAX_PINNED_SESSIONS = 200;

/** 会话标识最大字符数 */
export const MAX_PINNED_SESSION_ID_CHARS = 128;

/** 归一化置顶标识列表：去空白、去重、限长、限量并保留声明顺序 */
export function normalizePinnedSessionIds(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') {
      continue;
    }
    const id = item.trim();
    if (!id || id.length > MAX_PINNED_SESSION_ID_CHARS || seen.has(id)) {
      continue;
    }
    seen.add(id);
    out.push(id);
    if (out.length >= MAX_PINNED_SESSIONS) {
      break;
    }
  }
  return out;
}

/** 在置顶列表中设置单个会话状态，返回新的去重列表 */
export function applySessionPin(
  ids: readonly string[],
  sessionId: string,
  pinned: boolean,
): string[] {
  const target = sessionId.trim();
  if (!target) {
    return normalizePinnedSessionIds(ids);
  }
  const base = normalizePinnedSessionIds(ids).filter((id) => id !== target);
  if (!pinned) {
    return base;
  }
  return normalizePinnedSessionIds([target, ...base]);
}

/** 稳定分区：置顶行按原顺序在前，其余保持调用方顺序，未知置顶标识无副作用 */
export function sortPinnedFirst<T extends { id: string }>(
  rows: readonly T[],
  pinnedIds: ReadonlySet<string>,
): T[] {
  if (pinnedIds.size === 0) {
    return [...rows];
  }
  const top: T[] = [];
  const rest: T[] = [];
  for (const row of rows) {
    (pinnedIds.has(row.id) ? top : rest).push(row);
  }
  return top.length > 0 ? [...top, ...rest] : [...rows];
}
