/**
 * @jest-environment node
 */
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import type http from 'node:http';
import type { HistoryRecord } from '../core/history';
import type { TaskDto } from '../core/types';
import {
  createHistoryStore,
  type CreateHistoryStoreOptions,
  type HybridHistoryStore,
} from '../history/historyStore';
import type { NotificationQuery } from '../history/types';
import { DEFAULT_NOTICE_POLICY } from '../notice/policy';
import {
  authHeaders,
  createFakeHistory,
  request,
  startHarness,
} from './helpers/serverHarness';

/** 构造任务快照 */
const createTask = (
  gid: string,
  status = 'complete',
  errorMessage = '',
): TaskDto => ({
  gid,
  status,
  name: `${gid}.zip`,
  dir: '/downloads',
  totalLength: 100,
  completedLength: status === 'complete' ? 100 : 0,
  downloadSpeed: 0,
  uploadSpeed: 0,
  progress: status === 'complete' ? 100 : 0,
  connections: 0,
  isBt: false,
  errorCode: status === 'error' ? '1' : '',
  errorMessage,
  files: [],
});

/** 构造历史记录 */
const createRecord = (
  gid: string,
  recordedAt: number,
  status = 'complete',
  errorMessage = '',
): HistoryRecord => ({
  task: createTask(gid, status, errorMessage),
  recordedAt,
});

/** 默认通知查询 */
const baseQuery = (): NotificationQuery => ({
  offset: 0,
  limit: 20,
  unreadOnly: false,
  silence: 'exclude',
  category: null,
  from: null,
  to: null,
  sinceId: null,
});

describe('notifications store', () => {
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
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-notice-'));
    filePath = path.join(root, 'data', 'server-history.json');
    dbFile = path.join(root, 'data', 'server-history.db');
    stores = [];
  });

  afterEach(async () => {
    stores.forEach((store) => store.close());
    await fs.rm(root, { recursive: true, force: true });
  });

  it('任务完成与失败生成去重通知并支持已读', async () => {
    const store = makeStore();
    const now = Date.now();
    await store.write([
      createRecord('a', now - 2000),
      createRecord('b', now - 1000, 'error', 'disk full'),
    ]);
    await store.write([
      createRecord('a', now - 2000),
      createRecord('b', now - 1000, 'error', 'disk full'),
    ]);

    const list = await store.listNotifications(baseQuery());
    expect(list.total).toBe(2);
    expect(list.unread).toBe(2);
    expect(list.notifications.map((item) => item.category).sort()).toEqual([
      'task-complete',
      'task-error',
    ]);

    const unreadOnly = await store.listNotifications({
      ...baseQuery(),
      unreadOnly: true,
    });
    expect(unreadOnly.total).toBe(2);

    const target = list.notifications[0];
    expect(await store.markNotificationRead(target.id)).toBe(true);
    expect(await store.countUnread(false)).toBe(1);

    const afterRead = await store.listNotifications(baseQuery());
    expect(afterRead.notifications.find((item) => item.id === target.id)?.isRead).toBe(
      true,
    );

    expect(await store.markAllNotificationsRead(false)).toBe(1);
    expect(await store.countUnread(false)).toBe(0);
  });

  it('分类静默时保留记录但默认不展示', async () => {
    const store = makeStore({
      policy: { ...DEFAULT_NOTICE_POLICY, silent: true },
    });
    await store.write([createRecord('a', Date.now())]);

    const hidden = await store.listNotifications(baseQuery());
    expect(hidden.total).toBe(0);
    expect(hidden.notifications).toEqual([]);
    expect(await store.countUnread(false)).toBe(0);

    const included = await store.listNotifications({
      ...baseQuery(),
      silence: 'include',
    });
    expect(included.total).toBe(1);
    expect(included.notifications[0].silent).toBe(true);
    expect(await store.countUnread(true)).toBe(1);
  });

  it('运行时更新策略后按分类与静默生效', async () => {
    const store = makeStore();
    store.setNoticePolicy({ ...DEFAULT_NOTICE_POLICY, taskError: false });
    const now = Date.now();
    await store.write([
      createRecord('a', now - 2000),
      createRecord('b', now - 1000, 'error', 'disk full'),
    ]);

    const enabledOnly = await store.listNotifications(baseQuery());
    expect(enabledOnly.total).toBe(1);
    expect(enabledOnly.notifications[0].category).toBe('task-complete');

    store.setNoticePolicy({ ...DEFAULT_NOTICE_POLICY, silent: true });
    await store.write([
      createRecord('a', now - 2000),
      createRecord('b', now - 1000, 'error', 'disk full'),
      createRecord('c', now),
    ]);

    const hidden = await store.listNotifications(baseQuery());
    expect(hidden.total).toBe(1);
    expect(await store.countUnread(false)).toBe(1);
    const included = await store.listNotifications({
      ...baseQuery(),
      silence: 'include',
    });
    expect(included.total).toBe(2);
  });

  it('系统与插件分类按运行时开关与静默策略生效', async () => {
    const store = makeStore();
    store.setNoticePolicy({
      ...DEFAULT_NOTICE_POLICY,
      system: false,
      plugin: true,
    });
    const now = Date.now();
    expect(
      await store.emitNotification({
        sourceKey: 'engine:probe',
        category: 'engine',
        severity: 'warning',
        title: '引擎异常',
        body: '',
        gid: '',
        createTime: now,
      }),
    ).toBeNull();

    const plugin = await store.emitNotification({
      sourceKey: 'plugin:demo',
      category: 'plugin',
      severity: 'info',
      title: '插件通知',
      body: 'demo',
      gid: '',
      createTime: now,
    });
    expect(plugin?.category).toBe('plugin');

    store.setNoticePolicy({
      ...DEFAULT_NOTICE_POLICY,
      system: true,
      plugin: false,
      silent: true,
    });
    const tracker = await store.emitNotification({
      sourceKey: 'tracker:sync-failed',
      category: 'tracker',
      severity: 'warning',
      title: 'Tracker 同步失败',
      body: 'timeout',
      gid: '',
      createTime: now + 1,
    });
    expect(tracker?.silent).toBe(true);
    expect((await store.listNotifications(baseQuery())).total).toBe(1);
    const included = await store.listNotifications({
      ...baseQuery(),
      silence: 'include',
    });
    expect(included.total).toBe(2);
  });

  it('静默时段抑制展示并按未读策略写入记录', async () => {
    const store = makeStore({
      policy: {
        ...DEFAULT_NOTICE_POLICY,
        silentHours: { enabled: true, start: '22:00', end: '07:00' },
      },
    });
    const silentTime = new Date(2024, 0, 1, 23, 30).getTime();
    const silent = await store.emitNotification({
      sourceKey: 'task:silent:task-complete',
      category: 'task-complete',
      severity: 'info',
      title: '完成',
      body: '',
      gid: '',
      createTime: silentTime,
    });
    expect(silent?.silent).toBe(true);
    expect(silent?.isRead).toBe(false);
    expect((await store.listNotifications(baseQuery())).total).toBe(0);
    const included = await store.listNotifications({
      ...baseQuery(),
      silence: 'include',
    });
    expect(included.total).toBe(1);
    expect(included.notifications[0].isRead).toBe(false);

    const day = await store.emitNotification({
      sourceKey: 'task:day:task-complete',
      category: 'task-complete',
      severity: 'info',
      title: '完成',
      body: '',
      gid: '',
      createTime: new Date(2024, 0, 1, 12, 0).getTime(),
    });
    expect(day?.silent).toBe(false);
    expect(day?.isRead).toBe(false);
    expect(await store.countUnread(false)).toBe(1);
  });

  it('未读策略可将新通知与静默通知直接标记已读', async () => {
    const store = makeStore({
      policy: {
        ...DEFAULT_NOTICE_POLICY,
        unreadPolicy: { byDefault: false, silentUnread: true },
      },
    });
    const read = await store.emitNotification({
      sourceKey: 'task:read:task-complete',
      category: 'task-complete',
      severity: 'info',
      title: '完成',
      body: '',
      gid: '',
      createTime: Date.now(),
    });
    expect(read?.isRead).toBe(true);
    expect(await store.countUnread(false)).toBe(0);

    store.setNoticePolicy({
      ...DEFAULT_NOTICE_POLICY,
      silent: true,
      unreadPolicy: { byDefault: true, silentUnread: false },
    });
    const silentRead = await store.emitNotification({
      sourceKey: 'task:silent-read:task-complete',
      category: 'task-complete',
      severity: 'info',
      title: '完成',
      body: '',
      gid: '',
      createTime: Date.now() + 1,
    });
    expect(silentRead?.silent).toBe(true);
    expect(silentRead?.isRead).toBe(true);
    expect(await store.countUnread(true)).toBe(0);
  });

  it('关闭全部分类后不再写入新通知', async () => {
    const store = makeStore();
    store.setNoticePolicy({ ...DEFAULT_NOTICE_POLICY, enabled: false });
    await store.write([createRecord('a', Date.now())]);

    expect((await store.listNotifications(baseQuery())).total).toBe(0);
    const included = await store.listNotifications({
      ...baseQuery(),
      silence: 'include',
    });
    expect(included.total).toBe(0);
  });

  it('按分类分页并支持删除与清空', async () => {
    const store = makeStore();
    const now = Date.now();
    await store.write([
      createRecord('a', now - 3000),
      createRecord('b', now - 2000, 'error', 'failed'),
      createRecord('c', now - 1000),
    ]);

    const page = await store.listNotifications({
      ...baseQuery(),
      limit: 1,
      offset: 1,
      category: 'task-complete',
    });
    expect(page.total).toBe(2);
    expect(page.notifications).toHaveLength(1);

    const first = (await store.listNotifications(baseQuery())).notifications[0];
    expect(await store.removeNotification(first.id)).toBe(true);
    expect(await store.removeNotification(first.id)).toBe(false);

    expect(await store.clearNotifications(false)).toBe(2);
    expect((await store.listNotifications(baseQuery())).total).toBe(0);
  });
});

describe('notifications routes', () => {
  /** 当前测试服务 */
  let server: http.Server | null = null;
  /** 当前测试端口 */
  let port = 0;

  afterEach(async () => {
    if (server) {
      await new Promise<void>((resolve) => server?.close(() => resolve()));
      server = null;
    }
  });

  /**
   * 启动测试服务
   * @param history 历史查询服务
   * @returns 测试句柄
   */
  const start = async (
    history = createFakeHistory().history,
  ) => {
    const harness = await startHarness({}, undefined, history);
    server = harness.server;
    port = harness.port;
    return harness;
  };

  it('通知接口强制鉴权', async () => {
    await start();
    const routes = [
      '/api/notifications',
      '/api/notifications/unread-count',
      '/api/history/activity',
      '/api/history/transfer',
      '/api/history/status',
    ];
    for (const route of routes) {
      const response = await request(port, route);
      expect(response.status).toBe(401);
    }
  });

  it('分页查询通知并规范化参数', async () => {
    const fake = createFakeHistory();
    await start(fake.history);
    const response = await request(
      port,
      '/api/notifications?offset=2&limit=5&unread=1&silence=include&category=task-error',
      { headers: authHeaders },
    );
    expect(response.status).toBe(200);
    expect(fake.listNotifications).toHaveBeenCalledWith({
      offset: 2,
      limit: 5,
      unreadOnly: true,
      silence: 'include',
      category: 'task-error',
      from: null,
      to: null,
      sinceId: null,
    });
  });

  it('通知查询支持插件分类', async () => {
    const fake = createFakeHistory();
    await start(fake.history);
    const response = await request(port, '/api/notifications?category=plugin', {
      headers: authHeaders,
    });
    expect(response.status).toBe(200);
    expect(fake.listNotifications).toHaveBeenCalledWith(
      expect.objectContaining({ category: 'plugin' }),
    );
  });

  it('通知查询拒绝非法参数', async () => {
    await start();
    const cases = [
      '/api/notifications?limit=0',
      '/api/notifications?limit=9999',
      '/api/notifications?silence=unknown',
      '/api/notifications?category=unknown',
      '/api/notifications?from=20&to=10',
      '/api/history?status=unknown',
      '/api/history/activity?days=0',
    ];
    for (const route of cases) {
      const response = await request(port, route, { headers: authHeaders });
      expect(response.status).toBe(400);
    }
  });

  it('历史查询支持状态与时间范围', async () => {
    const fake = createFakeHistory();
    await start(fake.history);
    const response = await request(
      port,
      '/api/history?status=complete&from=100&to=200&limit=5',
      { headers: authHeaders },
    );
    expect(response.status).toBe(200);
    expect(fake.listHistory).toHaveBeenCalledWith({
      status: 'complete',
      offset: 0,
      limit: 5,
      from: 100,
      to: 200,
    });
  });

  it('查询活动、传输统计与存储状态', async () => {
    const fake = createFakeHistory();
    await start(fake.history);

    const activity = await request(port, '/api/history/activity?days=7', {
      headers: authHeaders,
    });
    expect(activity.status).toBe(200);
    expect(fake.listActivity).toHaveBeenCalledWith(7);

    const transfer = await request(
      port,
      '/api/history/transfer?from=10&to=20',
      { headers: authHeaders },
    );
    expect(transfer.status).toBe(200);
    expect(fake.queryTransfer).toHaveBeenCalledWith(10, 20);

    const status = await request(port, '/api/history/status', {
      headers: authHeaders,
    });
    expect(status.status).toBe(200);
    expect(fake.getStatus).toHaveBeenCalledTimes(1);
  });

  it('标记已读、全部已读与删除通知', async () => {
    const fake = createFakeHistory();
    await start(fake.history);

    const read = await request(port, '/api/notifications/12/read', {
      method: 'POST',
      headers: authHeaders,
    });
    expect(read.status).toBe(200);
    expect(fake.markNotificationRead).toHaveBeenCalledWith(12);

    const readAll = await request(port, '/api/notifications/read-all', {
      method: 'POST',
      headers: authHeaders,
    });
    expect(readAll.status).toBe(200);

    const removed = await request(port, '/api/notifications/12', {
      method: 'DELETE',
      headers: authHeaders,
    });
    expect(removed.status).toBe(200);
    expect(fake.removeNotification).toHaveBeenCalledWith(12);

    const cleared = await request(
      port,
      '/api/notifications?includeSilent=1',
      { method: 'DELETE', headers: authHeaders },
    );
    expect(cleared.status).toBe(200);
    expect(fake.clearNotifications).toHaveBeenCalledWith(true);
  });

  it('通知写操作在降级时返回 503', async () => {
    const fake = createFakeHistory();
    fake.getStatus.mockResolvedValue({
      sqliteAvailable: false,
      degraded: true,
      driver: 'none',
      dbFile: '',
      error: 'ABI mismatch',
      migrationApplied: false,
    });
    await start(fake.history);
    const response = await request(port, '/api/notifications/1/read', {
      method: 'POST',
      headers: authHeaders,
    });
    expect(response.status).toBe(503);
    expect(
      (response.body?.error as { code?: string } | undefined)?.code,
    ).toBe('NOTIFICATIONS_UNAVAILABLE');
  });

  it('通知主键非法或不存在时返回明确错误', async () => {
    const fake = createFakeHistory();
    fake.markNotificationRead.mockResolvedValueOnce(false);
    await start(fake.history);

    const invalid = await request(port, '/api/notifications/abc/read', {
      method: 'POST',
      headers: authHeaders,
    });
    expect(invalid.status).toBe(400);
    expect(
      (invalid.body?.error as { code?: string } | undefined)?.code,
    ).toBe('INVALID_NOTIFICATION_ID');

    const missing = await request(port, '/api/notifications/99/read', {
      method: 'POST',
      headers: authHeaders,
    });
    expect(missing.status).toBe(404);
    expect(
      (missing.body?.error as { code?: string } | undefined)?.code,
    ).toBe('NOTIFICATION_NOT_FOUND');
  });
});
