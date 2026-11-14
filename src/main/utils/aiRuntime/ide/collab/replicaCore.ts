/**
 * host 侧条目 diff 与 guest 副本 upsert。
 * 同 id 条目内容变化（例如流式消息）按覆盖处理，重复 id 不会在 guest 端重复出现。
 */
import type { CollabEntry } from './types';
import type { CollabGuestRecord } from './roomCore';

/** 条目稳定 key（缺 id 时按位置兜底） */
export function entryKey(entry: CollabEntry, index: number): string {
  const id = entry.id;
  return typeof id === 'string' && id.length > 0 ? id : `index-${index}`;
}

/** 条目 JSON（比较内容是否变化） */
function entryJson(entry: CollabEntry): string {
  try {
    return JSON.stringify(entry);
  } catch {
    return '';
  }
}

/** 条目 diff 结果 */
export interface EntryDiff {
  /** 是否需要整段重发快照 */
  resync: boolean;
  /** 需要追加/覆盖的条目 */
  changed: CollabEntry[];
}

/** 比较上一次与本次条目：前缀变化或条目减少时要求 resync */
export function diffEntries(previous: readonly CollabEntry[], next: readonly CollabEntry[]): EntryDiff {
  if (next.length < previous.length) {
    return { resync: true, changed: [] };
  }
  let firstChanged = previous.length;
  for (let index = 0; index < previous.length; index += 1) {
    const before = previous[index];
    const after = next[index];
    if (!before || !after || entryJson(before) !== entryJson(after)) {
      firstChanged = index;
      break;
    }
  }
  return { resync: false, changed: next.slice(firstChanged) };
}

/** 在条目列表中按 id upsert */
export function upsertEntry(
  entries: CollabEntry[],
  ids: Set<string>,
  entry: CollabEntry,
  key: string,
): void {
  if (ids.has(key)) {
    const index = entries.findIndex((item, position) => entryKey(item, position) === key);
    if (index >= 0) {
      entries[index] = entry;
      return;
    }
  }
  entries.push(entry);
  ids.add(key);
}

/** guest 副本应用一条增量（upsert + 推进序号） */
export function applyGuestEntry(guest: CollabGuestRecord, entry: CollabEntry, seq: number, key: string): void {
  upsertEntry(guest.entries, guest.entryIds, entry, key);
  guest.lastSeq = Math.max(guest.lastSeq, seq);
}
