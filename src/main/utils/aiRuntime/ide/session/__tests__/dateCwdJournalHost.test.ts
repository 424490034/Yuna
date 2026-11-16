// info 日期/工作目录 journal 宿主单测：线程状态种子 / 变化才记录 / 有界体积

import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import type { SessionEntry } from '../sessionEntriesCore';
import { DATE_CWD_JOURNAL_CUSTOM_TYPE } from '../dateCwdJournalCore';
import {
  resetDateCwdJournalState,
  resolveThreadDateCwdJournal,
} from '../dateCwdJournalHost';
import {
  appendCustomEntry,
  readSessionEntries,
  sessionFilePath,
  type SessionThreadMeta,
} from '../sessionStoreCore';

// info 构造一条已落盘的 journal custom entry
function journalEntry(input: {
  id: string;
  at: number;
  date: string;
  cwd: string;
}): SessionEntry {
  return {
    id: input.id,
    parentId: null,
    timestamp: input.at,
    kind: 'custom',
    data: {
      type: DATE_CWD_JOURNAL_CUSTOM_TYPE,
      version: 1,
      at: input.at,
      date: input.date,
      cwd: input.cwd,
      changes: ['initial'],
    },
  };
}

describe('日期/工作目录 journal 宿主', () => {
  beforeEach(() => {
    resetDateCwdJournalState();
  });

  it('首次轮次生成初始记录并返回提醒', () => {
    const result = resolveThreadDateCwdJournal({
      threadId: 't1',
      cwd: '/work/project',
      now: new Date(2026, 0, 2, 9, 0, 0).getTime(),
    });

    expect(result.changed).toBe(true);
    expect(result.appended?.changes).toEqual(['initial']);
    expect(result.reminder).toContain('2026-01-02');
    expect(result.reminder).toContain('/work/project');
  });

  it('同一轮次状态重复解析不写入', () => {
    const now = new Date(2026, 0, 2, 9, 0, 0).getTime();
    resolveThreadDateCwdJournal({ threadId: 't1', cwd: '/work/project', now });
    const second = resolveThreadDateCwdJournal({
      threadId: 't1',
      cwd: '/work/project',
      now: now + 60_000,
    });

    expect(second.changed).toBe(false);
    expect(second.appended).toBeNull();
    expect(second.reminder).toBeNull();
  });

  it('启动时从已落盘记录恢复基线', () => {
    const now = new Date(2026, 0, 2, 9, 0, 0).getTime();
    const entries = [
      journalEntry({ id: 'j1', at: now - 1000, date: '2026-01-02', cwd: '/work/project' }),
    ];

    const result = resolveThreadDateCwdJournal({
      threadId: 't1',
      cwd: '/work/project',
      now,
      entries,
    });

    expect(result.changed).toBe(false);
    expect(result.reminder).toBeNull();
  });

  it('恢复后日期或工作目录变化时才注入', () => {
    const now = new Date(2026, 0, 3, 9, 0, 0).getTime();
    const entries = [
      journalEntry({ id: 'j1', at: now - 1000, date: '2026-01-02', cwd: '/work/old' }),
    ];

    const result = resolveThreadDateCwdJournal({
      threadId: 't1',
      cwd: '/work/new',
      now,
      entries,
    });

    expect(result.changed).toBe(true);
    expect(result.appended?.changes).toEqual(['date', 'cwd']);
    expect(result.reminder).toContain('2026-01-03');
    expect(result.reminder).toContain('/work/new');
  });

  it('无工作目录时跳过 journal', () => {
    const result = resolveThreadDateCwdJournal({
      threadId: 't1',
      cwd: '',
      now: new Date(2026, 0, 2, 9, 0, 0).getTime(),
    });

    expect(result.changed).toBe(false);
    expect(result.appended).toBeNull();
    expect(result.reminder).toBeNull();
  });

  it('journal 记录受条目上限约束', () => {
    let now = new Date(2026, 0, 2, 9, 0, 0).getTime();
    for (let index = 0; index < 6; index += 1) {
      now += 1000;
      resolveThreadDateCwdJournal({
        threadId: 't1',
        cwd: `/work/${index}`,
        now,
        maxEntries: 2,
      });
    }
    const result = resolveThreadDateCwdJournal({
      threadId: 't1',
      cwd: '/work/6',
      now: now + 1000,
      maxEntries: 2,
    });

    expect(result.journal.entries).toHaveLength(2);
    expect(result.journal.entries.at(-1)?.cwd).toBe('/work/6');
  });

  it('落盘记录可在新进程状态中恢复基线', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'date-cwd-journal-'));
    const meta: SessionThreadMeta = { workspaceKey: 'ws', title: 't', createdAt: 1 };
    const now = new Date(2026, 0, 2, 9, 0, 0).getTime();
    try {
      await appendCustomEntry({
        root,
        meta,
        threadId: 't-persist',
        data: {
          type: DATE_CWD_JOURNAL_CUSTOM_TYPE,
          version: 1,
          at: now,
          date: '2026-01-02',
          cwd: '/work/project',
          changes: ['initial'],
        },
      });
      const file = sessionFilePath({ root, workspaceKey: 'ws', threadId: 't-persist' });
      const entries = await readSessionEntries(file);

      resetDateCwdJournalState();
      const same = resolveThreadDateCwdJournal({
        threadId: 't-persist',
        cwd: '/work/project',
        now,
        entries,
      });
      expect(same.changed).toBe(false);

      // info 新进程状态 + 日期变化：从落盘记录恢复后仍能识别跨天
      resetDateCwdJournalState();
      const nextDay = resolveThreadDateCwdJournal({
        threadId: 't-persist',
        cwd: '/work/project',
        now: now + 24 * 60 * 60 * 1000,
        entries,
      });
      expect(nextDay.changed).toBe(true);
      expect(nextDay.appended?.changes).toEqual(['date']);
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('跨日只追加一次，同日重复解析不再记录', () => {
    const dayOne = new Date(2026, 0, 2, 23, 59, 0).getTime();
    const dayTwo = new Date(2026, 0, 3, 0, 1, 0).getTime();
    const initial = resolveThreadDateCwdJournal({ threadId: 't-day', cwd: '/work', now: dayOne });
    expect(initial.journal.entries).toHaveLength(1);

    const crossed = resolveThreadDateCwdJournal({ threadId: 't-day', cwd: '/work', now: dayTwo });
    expect(crossed.appended?.changes).toEqual(['date']);
    expect(crossed.journal.entries).toHaveLength(2);

    const again = resolveThreadDateCwdJournal({ threadId: 't-day', cwd: '/work', now: dayTwo + 60_000 });
    expect(again.changed).toBe(false);
    expect(again.journal.entries).toHaveLength(2);
  });

  it('工作目录迁移只追加一次，回到原目录视为再次变化', () => {
    const now = new Date(2026, 0, 2, 9, 0, 0).getTime();
    resolveThreadDateCwdJournal({ threadId: 't-cwd', cwd: '/work/old', now });
    const moved = resolveThreadDateCwdJournal({ threadId: 't-cwd', cwd: '/work/new', now: now + 1000 });
    expect(moved.appended?.changes).toEqual(['cwd']);
    expect(moved.journal.entries).toHaveLength(2);

    const repeat = resolveThreadDateCwdJournal({ threadId: 't-cwd', cwd: '/work/new', now: now + 2000 });
    expect(repeat.changed).toBe(false);
    expect(repeat.journal.entries).toHaveLength(2);

    const back = resolveThreadDateCwdJournal({ threadId: 't-cwd', cwd: '/work/old', now: now + 3000 });
    expect(back.appended?.changes).toEqual(['cwd']);
    expect(back.journal.entries).toHaveLength(3);
  });

  it('相同日期与目录的提醒字节稳定（前缀不随轮次漂移）', () => {
    const now = new Date(2026, 0, 2, 9, 0, 0).getTime();
    const first = resolveThreadDateCwdJournal({ threadId: 't-stable-a', cwd: '/work/project', now });
    const second = resolveThreadDateCwdJournal({ threadId: 't-stable-b', cwd: '\\work\\project\\', now });

    expect(first.reminder).not.toBeNull();
    expect(second.reminder).toBe(first.reminder);
  });

  it('会话已存在但 entries 未加载时不记录，加载后不重放旧日期', () => {
    const now = new Date(2026, 0, 2, 9, 0, 0).getTime();
    const unknown = resolveThreadDateCwdJournal({
      threadId: 't-unknown',
      cwd: '/work/project',
      now,
      sessionExists: true,
    });
    expect(unknown.changed).toBe(false);
    expect(unknown.appended).toBeNull();
    expect(unknown.reminder).toBeNull();

    // info 加载出当日记录后不重放
    const entries = [
      journalEntry({ id: 'j1', at: now - 1000, date: '2026-01-02', cwd: '/work/project' }),
    ];
    const restored = resolveThreadDateCwdJournal({
      threadId: 't-unknown',
      cwd: '/work/project',
      now,
      entries,
      sessionExists: true,
    });
    expect(restored.changed).toBe(false);
    expect(restored.reminder).toBeNull();

    // info 次日照常追加一次
    resetDateCwdJournalState('t-unknown');
    const nextDay = resolveThreadDateCwdJournal({
      threadId: 't-unknown',
      cwd: '/work/project',
      now: now + 24 * 60 * 60 * 1000,
      entries,
      sessionExists: true,
    });
    expect(nextDay.appended?.changes).toEqual(['date']);
  });

  it('新会话（无落盘文件）首轮记初始记录', () => {
    const result = resolveThreadDateCwdJournal({
      threadId: 't-new',
      cwd: '/work/project',
      now: new Date(2026, 0, 2, 9, 0, 0).getTime(),
      sessionExists: false,
    });
    expect(result.appended?.changes).toEqual(['initial']);
  });
});
