/**
 * @jest-environment node
 */
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import type { HistoryRecord } from '../core/history';
import type { TaskDto } from '../core/types';
import {
  FileHistoryStore,
  createHistoryStore,
  type CreateHistoryStoreOptions,
  type HybridHistoryStore,
} from '../history/historyStore';
import { DEFAULT_NOTICE_POLICY } from '../notice/policy';
import { openSqliteDatabase } from '../history/sqliteDriver';
import {
  CURRENT_SQLITE_SCHEMA_VERSION,
  HistorySchemaTooNewError,
  SqliteHistoryStore,
} from '../history/sqliteStore';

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

/** 构造历史记录 */
const createRecord = (
  gid: string,
  recordedAt: number,
  status = 'complete',
  completedLength = 100,
): HistoryRecord => ({
  task: createTask(gid, status, completedLength),
  recordedAt,
});

/** 默认通知查询 */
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

describe('sqlite history store', () => {
  /** 临时目录 */
  let root = '';
  /** JSON 历史路径 */
  let filePath = '';
  /** 数据库路径 */
  let dbFile = '';
  /** 已创建的存储 */
  let stores: HybridHistoryStore[] = [];

  /**
   * 创建并跟踪存储
   * @param options 创建选项
   * @returns 历史存储
   */
  const makeStore = (
    options: Partial<CreateHistoryStoreOptions> = {},
  ): HybridHistoryStore => {
    const store = createHistoryStore(filePath, 100, {
      dbFile,
      policy: { ...DEFAULT_NOTICE_POLICY },
      ...options,
    });
    stores.push(store);
    return store;
  };

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-sqlite-history-'));
    filePath = path.join(root, 'data', 'server-history.json');
    dbFile = path.join(root, 'data', 'server-history.db');
    stores = [];
  });

  afterEach(async () => {
    stores.forEach((store) => store.close());
    await fs.rm(root, { recursive: true, force: true });
  });

  it('写入终态任务后支持分页、状态与时间范围查询', async () => {
    const store = makeStore();
    const now = Date.now();
    await store.write([
      createRecord('a', now - 3000),
      createRecord('b', now - 2000, 'error', 0),
      createRecord('c', now - 1000),
    ]);

    const all = await store.listHistory({
      offset: 0,
      limit: 2,
      status: 'all',
      from: null,
      to: null,
    });
    expect(all.total).toBe(3);
    expect(all.tasks.map((task) => task.gid)).toEqual(['c', 'b']);

    const completed = await store.listHistory({
      offset: 0,
      limit: 10,
      status: 'complete',
      from: null,
      to: null,
    });
    expect(completed.total).toBe(2);
    expect(completed.tasks.map((task) => task.gid)).toEqual(['c', 'a']);

    const range = await store.listHistory({
      offset: 0,
      limit: 10,
      status: 'all',
      from: now - 2500,
      to: now - 500,
    });
    expect(range.total).toBe(2);
    expect(range.tasks.map((task) => task.gid)).toEqual(['c', 'b']);
  });

  it('生成活动与传输统计', async () => {
    const store = makeStore();
    const now = Date.now();
    await store.write([
      createRecord('a', now - 3000, 'complete', 100),
      createRecord('b', now - 2000, 'complete', 50),
    ]);

    const activity = await store.listActivity(7, now);
    const completedCount = activity.days.reduce(
      (total, day) => total + day.downloadCompleted,
      0,
    );
    expect(activity.days).toHaveLength(7);
    expect(completedCount).toBe(2);

    const transfer = await store.queryTransfer(
      now - 24 * 60 * 60 * 1000,
      now + 60 * 1000,
    );
    expect(transfer.downloadBytes).toBe(150);
    expect(transfer.rangeDownloadBytes).toBe(150);
  });

  it('重复写入同一快照不重复生成通知', async () => {
    const store = makeStore();
    const now = Date.now();
    const record = createRecord('a', now);
    await store.write([record]);
    await store.write([record]);

    const result = await store.listNotifications(notificationQuery);
    expect(result.total).toBe(1);
    expect(result.notifications[0].sourceKey).toBe(
      'task:a:task-complete',
    );
  });

  it('启动时幂等迁移 JSON 历史且不补发旧通知', async () => {
    const now = Date.now();
    const records = [
      createRecord('a', now - 2000),
      createRecord('b', now - 1000, 'error', 0),
    ];
    await new FileHistoryStore(filePath, 100).write(records);

    const first = makeStore();
    expect((await first.read()).map((record) => record.task.gid)).toEqual([
      'a',
      'b',
    ]);
    const firstActivity = await first.listActivity(7, now);
    expect(
      firstActivity.days.reduce(
        (total, day) => total + day.downloadCompleted,
        0,
      ),
    ).toBe(1);
    first.close();

    const second = makeStore();
    const secondActivity = await second.listActivity(7, now);
    expect(
      secondActivity.days.reduce(
        (total, day) => total + day.downloadCompleted,
        0,
      ),
    ).toBe(1);
    const notifications = await second.listNotifications(notificationQuery);
    expect(notifications.total).toBe(0);
    const status = await second.getStatus();
    expect(status.sqliteAvailable).toBe(true);
    expect(status.migrationApplied).toBe(true);
  });

  it('数据库不可用时降级到 JSON 且不抛错', async () => {
    const store = makeStore({
      openDatabase: () => ({
        db: null,
        driver: 'none',
        error: 'NODE_MODULE_VERSION mismatch',
      }),
    });
    const now = Date.now();
    await store.write([createRecord('a', now)]);

    expect((await store.read()).map((record) => record.task.gid)).toEqual([
      'a',
    ]);
    const result = await store.listNotifications(notificationQuery);
    expect(result.degraded).toBe(true);
    expect(result.notifications).toEqual([]);
    const status = await store.getStatus();
    expect(status.sqliteAvailable).toBe(false);
    expect(status.degraded).toBe(true);
    expect(status.error).toContain('NODE_MODULE_VERSION');
  });

  it('隔离损坏数据库并自动重建', async () => {
    await fs.mkdir(path.dirname(dbFile), { recursive: true });
    await fs.writeFile(dbFile, 'not a sqlite database');
    let calls = 0;
    const store = makeStore({
      openDatabase: (file) => {
        calls += 1;
        if (calls === 1) {
          return {
            db: null,
            driver: 'none',
            error: 'SQLITE_CORRUPT: database disk image is malformed',
          };
        }
        return openSqliteDatabase(file);
      },
    });
    const status = await store.getStatus();
    expect(calls).toBe(2);
    expect(status.sqliteAvailable).toBe(true);
    expect(status.recovered).toBe(true);
    expect(status.quarantineFile).toContain('.corrupt-');
    const entries = await fs.readdir(path.dirname(dbFile));
    expect(entries.some((name) => name.includes('.corrupt-'))).toBe(true);
  });

  it('一键重建会隔离旧库并从 JSON 恢复历史', async () => {
    const store = makeStore();
    const now = Date.now();
    await store.write([createRecord('a', now)]);
    const status = await store.rebuildDatabase();
    expect(status.sqliteAvailable).toBe(true);
    expect(status.recovered).toBe(true);
    expect(status.quarantineFile).toContain('.corrupt-');
    expect((await store.read()).map((record) => record.task.gid)).toEqual([
      'a',
    ]);
  });

  it('写入结构版本并拒绝更高版本', () => {
    const opened = openSqliteDatabase(dbFile);
    if (!opened.db) {
      throw new Error(opened.error || 'SQLite 不可用');
    }
    const db = opened.db;
    const store = new SqliteHistoryStore(db, {
      maxRecords: 100,
      policy: { ...DEFAULT_NOTICE_POLICY },
    });
    store.init();
    expect(store.getSchemaVersion()).toBe(CURRENT_SQLITE_SCHEMA_VERSION);
    db.prepare(
      'INSERT INTO schema_version (version, appliedAt) VALUES (?, ?)',
    ).run(CURRENT_SQLITE_SCHEMA_VERSION + 1, Date.now());
    expect(() =>
      new SqliteHistoryStore(db, {
        maxRecords: 100,
        policy: { ...DEFAULT_NOTICE_POLICY },
      }).init(),
    ).toThrow(HistorySchemaTooNewError);
    store.close();
  });
});
