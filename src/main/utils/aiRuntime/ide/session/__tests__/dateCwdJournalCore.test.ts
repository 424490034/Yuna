// info 日期/工作目录 journal 纯核单测：变化记录 / 无变化不写 / 有界截断 / 稳定渲染

import {
  createEmptyDateCwdJournal,
  formatLocalCalendarDate,
  normalizeJournalCwd,
  renderDateCwdReminderText,
  resolveDateCwdJournalUpdate,
  DEFAULT_DATE_CWD_JOURNAL_MAX_ENTRIES,
  type DateCwdJournal,
} from '../dateCwdJournalCore';

// info 生成快照（默认固定日期与工作目录）
function snapshot(date = '2026-01-02', cwd = '/work/project') {
  return { date, cwd };
}

describe('日期与工作目录归一', () => {
  it('本地日历日期按年月日补零', () => {
    expect(formatLocalCalendarDate(new Date(2026, 0, 2, 3, 4, 5))).toBe('2026-01-02');
    expect(formatLocalCalendarDate(new Date(2026, 11, 31, 23, 59, 59))).toBe('2026-12-31');
  });

  it('工作目录统一斜杠并去掉尾部分隔符', () => {
    expect(normalizeJournalCwd('  D:\\work\\project\\  ')).toBe('D:/work/project');
    expect(normalizeJournalCwd('/work/project/')).toBe('/work/project');
    expect(normalizeJournalCwd('/')).toBe('/');
    expect(normalizeJournalCwd('   ')).toBe('');
  });

  it('提醒文本与既有 system-reminder 格式一致', () => {
    expect(renderDateCwdReminderText(snapshot())).toBe(
      "<system-reminder>\nToday: 2026-01-02; current working directory: '/work/project'. Do not repeat this information in your reply.\n</system-reminder>",
    );
  });
});

describe('日期/工作目录变化记录', () => {
  it('首次生成初始记录并返回提醒', () => {
    const result = resolveDateCwdJournalUpdate({
      journal: createEmptyDateCwdJournal(),
      snapshot: snapshot(),
      now: 1000,
    });

    expect(result.changed).toBe(true);
    expect(result.entry?.changes).toEqual(['initial']);
    expect(result.reminder).toContain('2026-01-02');
    expect(result.reminder).toContain('/work/project');
  });

  it('日期跨天记录 date 变化', () => {
    const first = resolveDateCwdJournalUpdate({
      journal: createEmptyDateCwdJournal(),
      snapshot: snapshot('2026-01-02', '/work/project'),
      now: 1000,
    });
    const second = resolveDateCwdJournalUpdate({
      journal: first.journal,
      snapshot: snapshot('2026-01-03', '/work/project'),
      now: 2000,
    });

    expect(second.changed).toBe(true);
    expect(second.entry?.changes).toEqual(['date']);
    expect(second.reminder).toContain('2026-01-03');
  });

  it('工作目录变化记录 cwd 变化', () => {
    const first = resolveDateCwdJournalUpdate({
      journal: createEmptyDateCwdJournal(),
      snapshot: snapshot('2026-01-02', '/work/old'),
      now: 1000,
    });
    const second = resolveDateCwdJournalUpdate({
      journal: first.journal,
      snapshot: snapshot('2026-01-02', '/work/new'),
      now: 2000,
    });

    expect(second.changed).toBe(true);
    expect(second.entry?.changes).toEqual(['cwd']);
    expect(second.reminder).toContain('/work/new');
  });

  it('日期与工作目录同时变化记录两项', () => {
    const first = resolveDateCwdJournalUpdate({
      journal: createEmptyDateCwdJournal(),
      snapshot: snapshot('2026-01-02', '/work/old'),
      now: 1000,
    });
    const second = resolveDateCwdJournalUpdate({
      journal: first.journal,
      snapshot: snapshot('2026-01-03', '/work/new'),
      now: 2000,
    });

    expect(second.entry?.changes).toEqual(['date', 'cwd']);
  });

  it('尾部分隔符差异不算工作目录变化', () => {
    const first = resolveDateCwdJournalUpdate({
      journal: createEmptyDateCwdJournal(),
      snapshot: snapshot('2026-01-02', '/work/project/'),
      now: 1000,
    });
    const second = resolveDateCwdJournalUpdate({
      journal: first.journal,
      snapshot: snapshot('2026-01-02', '/work/project'),
      now: 2000,
    });

    expect(second.changed).toBe(false);
    expect(second.journal).toBe(first.journal);
  });

  it('无变化不追加记录且不返回提醒', () => {
    const first = resolveDateCwdJournalUpdate({
      journal: createEmptyDateCwdJournal(),
      snapshot: snapshot(),
      now: 1000,
    });
    const second = resolveDateCwdJournalUpdate({
      journal: first.journal,
      snapshot: snapshot(),
      now: 9999,
    });

    expect(second.changed).toBe(false);
    expect(second.entry).toBeUndefined();
    expect(second.reminder).toBeNull();
    expect(second.journal.entries).toHaveLength(1);
    expect(second.journal).toBe(first.journal);
  });
});

describe('journal 有界截断', () => {
  it('超过条目上限时保留最新记录', () => {
    let journal: DateCwdJournal = createEmptyDateCwdJournal();
    for (let index = 0; index < DEFAULT_DATE_CWD_JOURNAL_MAX_ENTRIES + 5; index += 1) {
      const result = resolveDateCwdJournalUpdate({
        journal,
        snapshot: snapshot('2026-01-02', `/work/${index}`),
        now: 1000 + index,
        maxEntries: 3,
      });
      journal = result.journal;
    }

    expect(journal.entries).toHaveLength(3);
    expect(journal.entries.at(-1)?.cwd).toBe(
      `/work/${DEFAULT_DATE_CWD_JOURNAL_MAX_ENTRIES + 4}`,
    );
    expect(journal.last?.cwd).toBe(
      `/work/${DEFAULT_DATE_CWD_JOURNAL_MAX_ENTRIES + 4}`,
    );
  });

  it('超过字节上限时从最旧记录开始丢弃', () => {
    let journal: DateCwdJournal = createEmptyDateCwdJournal();
    for (let index = 0; index < 6; index += 1) {
      const result = resolveDateCwdJournalUpdate({
        journal,
        snapshot: snapshot('2026-01-02', `/work/${'x'.repeat(64)}-${index}`),
        now: 1000 + index,
        maxEntries: 32,
        maxBytes: 320,
      });
      journal = result.journal;
    }

    expect(journal.entries.length).toBeGreaterThan(0);
    expect(journal.entries.length).toBeLessThan(6);
    expect(journal.entries.at(-1)?.cwd).toContain('-5');
  });
});
