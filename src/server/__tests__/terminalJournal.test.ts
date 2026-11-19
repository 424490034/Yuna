/**
 * @jest-environment node
 */
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import type { TerminalJournalEntry } from '../core/history';
import type { TaskDto } from '../core/types';
import {
  createHistoryStore,
  type HybridHistoryStore,
} from '../history/historyStore';
import { createTerminalJournal } from '../history/terminalJournal';
import { replayTerminalJournal } from '../history/terminalRecovery';
import { DEFAULT_NOTICE_POLICY } from '../notice/policy';

/** 构造任务快照 */
const createTask = (
  gid: string,
  status = 'complete',
  completedLength = 100,
): TaskDto => ({
  gid,
  status,
  name: `${gid}.zip`,
  dir: '/downloads',
  totalLength: 100,
  completedLength,
  downloadSpeed: 0,
  uploadSpeed: 0,
  progress: 100,
  connections: 0,
  isBt: false,
  errorCode: status === 'error' ? '1' : '',
  errorMessage: status === 'error' ? 'disk full' : '',
  files: [],
});

/** 构造终态记录 */
const createEntry = (
  gid: string,
  occurredAt: number,
  status = 'complete',
): TerminalJournalEntry => ({
  gid,
  status: status as TerminalJournalEntry['status'],
  occurredAt,
  task: createTask(gid, status),
});

/** 通知查询参数 */
const notificationQuery = {
  offset: 0,
  limit: 20,
  unreadOnly: false,
  silence: 'exclude' as const,
  category: null,
  from: null,
  to: null,
  sinceId: null,
};

describe('terminal journal', () => {
  /** 临时目录 */
  let root = '';
  /** journal 路径 */
  let journalFile = '';
  /** JSON 历史路径 */
  let historyFile = '';
  /** SQLite 路径 */
  let dbFile = '';
  /** 已创建的历史存储 */
  let stores: HybridHistoryStore[] = [];

  /**
   * 创建并跟踪历史存储
   * @returns 历史存储
   */
  const makeStore = (): HybridHistoryStore => {
    const store = createHistoryStore(historyFile, 100, {
      dbFile,
      policy: { ...DEFAULT_NOTICE_POLICY },
    });
    stores.push(store);
    return store;
  };

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-terminal-journal-'));
    journalFile = path.join(root, 'data', 'terminal-finalize-journal.jsonl');
    historyFile = path.join(root, 'data', 'server-history.json');
    dbFile = path.join(root, 'data', 'server-history.db');
    stores = [];
  });

  afterEach(async () => {
    stores.forEach((store) => store.close());
    await fs.rm(root, { recursive: true, force: true });
  });

  it('追加记录后可读取并标记应用', async () => {
    const journal = createTerminalJournal(journalFile);
    const entry = createEntry('a', Date.now());
    journal.append(entry);

    const loaded = journal.load();
    expect(loaded.corruptLines).toBe(0);
    expect(loaded.entries).toHaveLength(1);
    expect(loaded.entries[0].task.gid).toBe('a');

    journal.markApplied('a');
    expect(journal.load().entries).toEqual([]);
    expect(journal.pendingCount()).toBe(0);
  });

  it('批量追加记录后统一落盘', async () => {
    const journal = createTerminalJournal(journalFile);
    const now = Date.now();
    journal.appendMany([
      { ...createEntry('a', now), task: createTask('a') },
      { ...createEntry('b', now - 1, 'error'), task: createTask('b', 'error') },
    ]);

    const loaded = createTerminalJournal(journalFile).load();
    expect(loaded.entries.map((entry) => entry.gid)).toEqual(['a', 'b']);
    expect(loaded.corruptLines).toBe(0);
  });

  it('关闭前 flush 将待恢复记录同步到磁盘', async () => {
    const journal = createTerminalJournal(journalFile);
    const entry = createEntry('flush-entry', Date.now());
    journal.append(entry);
    journal.flush();

    const raw = await fs.readFile(journalFile, 'utf8');
    expect(raw).toContain('"gid":"flush-entry"');
    expect(createTerminalJournal(journalFile).pendingCount()).toBe(1);
  });

  it('尾部截断后追加不会污染新记录', async () => {
    await fs.mkdir(path.dirname(journalFile), { recursive: true });
    await fs.writeFile(journalFile, '{"version":1', 'utf8');
    const journal = createTerminalJournal(journalFile);
    journal.append(createEntry('a', Date.now()));

    const loaded = createTerminalJournal(journalFile).load();
    expect(loaded.entries.map((entry) => entry.gid)).toEqual(['a']);
    expect(loaded.corruptLines).toBeGreaterThanOrEqual(1);
  });

  it('同一任务保留首个待恢复终态', async () => {
    const journal = createTerminalJournal(journalFile);
    const now = Date.now();
    journal.append(createEntry('a', now, 'complete'));
    journal.append(createEntry('a', now + 1, 'removed'));

    const loaded = journal.load();
    expect(loaded.entries).toHaveLength(1);
    expect(loaded.entries[0].status).toBe('complete');
  });

  it('跳过损坏与截断行并保留可恢复记录', async () => {
    await fs.mkdir(path.dirname(journalFile), { recursive: true });
    const valid = JSON.stringify({
      version: 1,
      kind: 'terminal',
      gid: 'a',
      status: 'complete',
      occurredAt: Date.now(),
      task: createTask('a'),
    });
    await fs.writeFile(
      journalFile,
      `${valid}\n{"version":1,"kind":"terminal","gid":"b"\nnot-json\n`,
      'utf8',
    );

    const journal = createTerminalJournal(journalFile);
    const loaded = journal.load();
    expect(loaded.entries.map((entry) => entry.gid)).toEqual(['a']);
    expect(loaded.corruptLines).toBeGreaterThanOrEqual(2);
  });

  it('崩溃后回放终态并补齐活动、传输与通知', async () => {
    const now = Date.now();
    const journal = createTerminalJournal(journalFile);
    journal.append(createEntry('a', now, 'complete'));

    const store = makeStore();
    const result = await replayTerminalJournal({
      journal,
      historyStore: store,
      maxHistory: 100,
    });

    expect(result.recovered).toBe(1);
    const records = await store.read();
    expect(records.map((record) => record.task.gid)).toEqual(['a']);
    const activity = await store.listActivity(7, now);
    expect(
      activity.days.reduce((total, day) => total + day.downloadCompleted, 0),
    ).toBe(1);
    const transfer = await store.queryTransfer(now - 1000, now + 1000);
    expect(transfer.downloadBytes).toBe(100);
    const notifications = await store.listNotifications(notificationQuery);
    expect(notifications.total).toBe(1);
    expect(journal.pendingCount()).toBe(0);

    const repeated = await replayTerminalJournal({
      journal: createTerminalJournal(journalFile),
      historyStore: store,
      maxHistory: 100,
    });
    expect(repeated.recovered).toBe(0);
    expect((await store.read()).map((record) => record.task.gid)).toEqual(['a']);
  });

  it('重复回放不重复历史、通知与统计', async () => {
    const now = Date.now();
    const first = createTerminalJournal(journalFile);
    first.append(createEntry('a', now, 'complete'));
    const store = makeStore();
    await replayTerminalJournal({
      journal: first,
      historyStore: store,
      maxHistory: 100,
    });

    const second = createTerminalJournal(journalFile);
    second.append(createEntry('a', now, 'complete'));
    const replay = await replayTerminalJournal({
      journal: second,
      historyStore: store,
      maxHistory: 100,
    });

    expect(replay.recovered).toBe(1);
    expect((await store.read()).map((record) => record.task.gid)).toEqual(['a']);
    const activity = await store.listActivity(7, now);
    expect(
      activity.days.reduce((total, day) => total + day.downloadCompleted, 0),
    ).toBe(1);
    const transfer = await store.queryTransfer(now - 1000, now + 1000);
    expect(transfer.downloadBytes).toBe(100);
    const notifications = await store.listNotifications(notificationQuery);
    expect(notifications.total).toBe(1);
  });

  it('历史已写入但未标记时回放仍不翻倍统计', async () => {
    const now = Date.now();
    const store = makeStore();
    await store.write([{ task: createTask('a'), recordedAt: now }]);
    const journal = createTerminalJournal(journalFile);
    journal.append(createEntry('a', now, 'complete'));

    const result = await replayTerminalJournal({
      journal,
      historyStore: store,
      maxHistory: 100,
    });

    expect(result.recovered).toBe(1);
    const transfer = await store.queryTransfer(now - 1000, now + 1000);
    expect(transfer.downloadBytes).toBe(100);
    const notifications = await store.listNotifications(notificationQuery);
    expect(notifications.total).toBe(1);
  });
});
