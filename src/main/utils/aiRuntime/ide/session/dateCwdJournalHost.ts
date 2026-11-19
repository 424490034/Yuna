// info 日期/工作目录 journal 宿主：按线程持有状态、从已落盘记录恢复基线、只在变化时产出提醒
// info 提醒由调用方放入轮次易变段（末条 user），不触碰 system 缓存前缀

import type { SessionEntry } from './sessionEntriesCore';
import {
  DATE_CWD_JOURNAL_CUSTOM_TYPE,
  DEFAULT_DATE_CWD_JOURNAL_MAX_BYTES,
  DEFAULT_DATE_CWD_JOURNAL_MAX_ENTRIES,
  createEmptyDateCwdJournal,
  formatLocalCalendarDate,
  journalFromEntries,
  normalizeDateCwdSnapshot,
  resolveDateCwdJournalUpdate,
  type DateCwdChangeKind,
  type DateCwdJournal,
  type DateCwdJournalEntry,
} from './dateCwdJournalCore';

/** 线程级 journal 状态（进程内；磁盘记录负责恢复基线） */
const journals = new Map<string, DateCwdJournal>();

/** 一次解析的入参 */
export interface ThreadDateCwdJournalInput {
  /** 线程 id */
  threadId: string;
  /** 当前工作目录 */
  cwd: string;
  /** 当前时刻（毫秒） */
  now: number;
  /** 已加载的会话 entry（首次解析时用于恢复基线；undefined 表示尚未加载） */
  entries?: readonly SessionEntry[];
  /**
   * 会话是否已有落盘文件。
   * info 缓存未命中且文件已存在时基线未知：此时不盲目记 initial，避免恢复后重放当天日期。
   */
  sessionExists?: boolean;
  /** journal 条目上限 */
  maxEntries?: number;
  /** journal 体积上限（字节） */
  maxBytes?: number;
}

/** 一次解析的结果 */
export interface ThreadDateCwdJournalResult {
  /** 是否发生变化 */
  changed: boolean;
  /** 新增记录（无变化为 null） */
  appended: DateCwdJournalEntry | null;
  /** 本轮提醒文本（无变化为 null） */
  reminder: string | null;
  /** 更新后的 journal */
  journal: DateCwdJournal;
}

/** 合法变化类型守卫 */
function isChangeKind(value: unknown): value is DateCwdChangeKind {
  return value === 'initial' || value === 'date' || value === 'cwd';
}

/** 从 custom entry 解析 journal 记录（形状不合法返回 null） */
function parseJournalEntry(entry: SessionEntry): DateCwdJournalEntry | null {
  if (entry.kind !== 'custom') {
    return null;
  }
  const data = entry.data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return null;
  }
  const record = data as Record<string, unknown>;
  if (record.type !== DATE_CWD_JOURNAL_CUSTOM_TYPE) {
    return null;
  }
  const { at, date, cwd, changes } = record;
  if (typeof at !== 'number' || typeof date !== 'string' || typeof cwd !== 'string') {
    return null;
  }
  const validChanges = Array.isArray(changes) ? changes.filter(isChangeKind) : [];
  return {
    at,
    date,
    cwd,
    changes: validChanges.length > 0 ? validChanges : ['initial'],
  };
}

/** 从会话 entry 还原 journal（保持时间正序） */
export function journalFromSessionEntries(
  entries: readonly SessionEntry[],
  options?: { maxEntries?: number; maxBytes?: number },
): DateCwdJournal {
  const parsed: DateCwdJournalEntry[] = [];
  for (const entry of entries) {
    const item = parseJournalEntry(entry);
    if (item) {
      parsed.push(item);
    }
  }
  return journalFromEntries(parsed, options);
}

/**
 * 解析本轮是否需要注入日期/工作目录提醒
 * 首次解析从已落盘 entry 恢复基线；同一线程后续轮次复用进程内状态。
 */
export function resolveThreadDateCwdJournal(
  input: ThreadDateCwdJournalInput,
): ThreadDateCwdJournalResult {
  const maxEntries = input.maxEntries ?? DEFAULT_DATE_CWD_JOURNAL_MAX_ENTRIES;
  const maxBytes = input.maxBytes ?? DEFAULT_DATE_CWD_JOURNAL_MAX_BYTES;
  const cached = journals.get(input.threadId);
  // info 已有会话文件但 entries 尚未加载：基线未知，跳过本轮（等加载后再判定），
  // info 否则会以「initial + 当天日期」重放已在历史中记录过的提醒
  if (!cached && input.entries === undefined && input.sessionExists === true) {
    return {
      changed: false,
      appended: null,
      reminder: null,
      journal: createEmptyDateCwdJournal(),
    };
  }
  const existing = cached
    ?? (input.entries
      ? journalFromSessionEntries(input.entries, { maxEntries, maxBytes })
      : createEmptyDateCwdJournal());

  const snapshot = normalizeDateCwdSnapshot({
    date: formatLocalCalendarDate(input.now),
    cwd: input.cwd,
  });
  if (!snapshot.cwd) {
    journals.set(input.threadId, existing);
    return { changed: false, appended: null, reminder: null, journal: existing };
  }

  const update = resolveDateCwdJournalUpdate({
    journal: existing,
    snapshot,
    now: input.now,
    maxEntries,
    maxBytes,
  });
  journals.set(input.threadId, update.journal);
  return {
    changed: update.changed,
    appended: update.entry ?? null,
    reminder: update.reminder,
    journal: update.journal,
  };
}

/** 重置线程 journal 状态（缺省重置全部；测试与线程删除联动） */
export function resetDateCwdJournalState(threadId?: string): void {
  if (threadId === undefined) {
    journals.clear();
    return;
  }
  journals.delete(threadId);
}
