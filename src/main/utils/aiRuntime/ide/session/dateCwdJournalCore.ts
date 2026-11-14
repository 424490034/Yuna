// info 日期/工作目录变化 journal 纯核：只在变化时记录、有界截断、稳定提醒文本
// info 提醒只进入轮次易变段（末条 user），不进入 system 缓存前缀

/** journal 自定义 entry 类型标识 */
export const DATE_CWD_JOURNAL_CUSTOM_TYPE = 'date_cwd_journal';

/** 默认 journal 条目上限 */
export const DEFAULT_DATE_CWD_JOURNAL_MAX_ENTRIES = 32;

/** 默认 journal 序列化体积上限（字节） */
export const DEFAULT_DATE_CWD_JOURNAL_MAX_BYTES = 4096;

/** 变化类型 */
export type DateCwdChangeKind = 'initial' | 'date' | 'cwd';

/** 日期与工作目录快照 */
export interface DateCwdSnapshot {
  /** 本地日历日期（YYYY-MM-DD） */
  date: string;
  /** 规范化后的工作目录 */
  cwd: string;
}

/** 一条变化记录 */
export interface DateCwdJournalEntry extends DateCwdSnapshot {
  /** 记录时刻（毫秒） */
  at: number;
  /** 本次变化项 */
  changes: DateCwdChangeKind[];
}

/** journal 状态 */
export interface DateCwdJournal {
  /** 变化记录（时间正序） */
  entries: readonly DateCwdJournalEntry[];
  /** 最近一次快照 */
  last: DateCwdSnapshot | null;
}

/** 变化判定结果 */
export interface DateCwdJournalUpdate {
  /** 更新后的 journal（无变化时返回原引用） */
  journal: DateCwdJournal;
  /** 是否发生变化 */
  changed: boolean;
  /** 新增记录（无变化时缺省） */
  entry?: DateCwdJournalEntry;
  /** 本轮提醒文本（无变化时为 null） */
  reminder: string | null;
}

/** 创建空 journal */
export function createEmptyDateCwdJournal(): DateCwdJournal {
  return { entries: [], last: null };
}

/** 本地日历日期（避免 UTC 跨时区把日期算错） */
export function formatLocalCalendarDate(now: number | Date): string {
  const date = now instanceof Date ? now : new Date(now);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** 工作目录归一：去空白、统一斜杠、去尾部斜杠（根路径保留） */
export function normalizeJournalCwd(cwd: string): string {
  const trimmed = cwd.trim().replace(/\\/g, '/');
  if (!trimmed) {
    return '';
  }
  const withoutTrailing = trimmed.replace(/\/+$/, '');
  return withoutTrailing || '/';
}

/** 归一化快照 */
export function normalizeDateCwdSnapshot(snapshot: DateCwdSnapshot): DateCwdSnapshot {
  return {
    date: snapshot.date.trim(),
    cwd: normalizeJournalCwd(snapshot.cwd),
  };
}

/** 渲染日期/工作目录提醒（与既有 system-reminder 字节格式一致） */
export function renderDateCwdReminderText(snapshot: DateCwdSnapshot): string {
  return `<system-reminder>\nToday: ${snapshot.date}; current working directory: '${snapshot.cwd}'. Do not repeat this information in your reply.\n</system-reminder>`;
}

/** 单条记录序列化体积估算 */
function estimateEntryBytes(entry: DateCwdJournalEntry): number {
  return Buffer.byteLength(JSON.stringify(entry), 'utf8');
}

/** journal 序列化体积估算 */
export function estimateDateCwdJournalBytes(journal: DateCwdJournal): number {
  let total = 0;
  for (const entry of journal.entries) {
    total += estimateEntryBytes(entry);
  }
  return total;
}

/** 按条目数与字节数双上限截断（始终保留最新一条） */
function boundEntries(
  entries: readonly DateCwdJournalEntry[],
  maxEntries: number,
  maxBytes: number,
): DateCwdJournalEntry[] {
  const kept = entries.slice(Math.max(0, entries.length - Math.max(1, maxEntries)));
  let total = kept.reduce((sum, entry) => sum + estimateEntryBytes(entry), 0);
  while (kept.length > 1 && total > Math.max(1, maxBytes)) {
    const removed = kept.shift();
    if (removed) {
      total -= estimateEntryBytes(removed);
    }
  }
  return kept;
}

/** 从已落盘记录重建 journal（保持时间正序，受上限约束） */
export function journalFromEntries(
  entries: readonly DateCwdJournalEntry[],
  options?: { maxEntries?: number; maxBytes?: number },
): DateCwdJournal {
  const maxEntries = options?.maxEntries ?? DEFAULT_DATE_CWD_JOURNAL_MAX_ENTRIES;
  const maxBytes = options?.maxBytes ?? DEFAULT_DATE_CWD_JOURNAL_MAX_BYTES;
  const bounded = boundEntries(entries, maxEntries, maxBytes);
  const latest = bounded.at(-1);
  return {
    entries: bounded,
    last: latest ? { date: latest.date, cwd: latest.cwd } : null,
  };
}

/**
 * 解析一次日期/工作目录变化
 * 无变化返回原 journal 引用与 null 提醒；有变化时追加记录并返回可注入提醒。
 */
export function resolveDateCwdJournalUpdate(input: {
  /** 当前 journal */
  journal: DateCwdJournal;
  /** 本轮快照（日期与工作目录） */
  snapshot: DateCwdSnapshot;
  /** 当前时刻（毫秒） */
  now: number;
  /** 条目上限（缺省使用默认值） */
  maxEntries?: number;
  /** 体积上限（缺省使用默认值） */
  maxBytes?: number;
}): DateCwdJournalUpdate {
  const snapshot = normalizeDateCwdSnapshot(input.snapshot);
  const previous = input.journal.last;
  if (previous && previous.date === snapshot.date && previous.cwd === snapshot.cwd) {
    return { journal: input.journal, changed: false, reminder: null };
  }

  const changes: DateCwdChangeKind[] = [];
  if (!previous) {
    changes.push('initial');
  } else {
    if (previous.date !== snapshot.date) {
      changes.push('date');
    }
    if (previous.cwd !== snapshot.cwd) {
      changes.push('cwd');
    }
  }

  const entry: DateCwdJournalEntry = {
    at: input.now,
    date: snapshot.date,
    cwd: snapshot.cwd,
    changes,
  };
  const journal = journalFromEntries([...input.journal.entries, entry], {
    maxEntries: input.maxEntries,
    maxBytes: input.maxBytes,
  });
  return {
    journal,
    changed: true,
    entry,
    reminder: renderDateCwdReminderText(snapshot),
  };
}
