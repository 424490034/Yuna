/**
 * @jest-environment node
 */
import http from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { createApp } from '../app';
import { loadServerConfig, type HeadlessServerConfig } from '../config';
import { createHeadlessAuthRuntime, type HeadlessAuthRuntime } from '../auth/runtime';
import { createDeviceTokenStore } from '../auth/deviceTokenStore';
import { createPairingService } from '../auth/pairing';
import type { TaskDto } from '../core/types';
import type { NotificationRecord } from '../history/types';
import { createFakeCore, createFakeHistory, request } from './helpers/serverHarness';

/** 操作员请求头 */
const OPERATOR = { authorization: 'Bearer secret-token' };

/** 构建任务 */
const buildTask = (gid: string, name: string): TaskDto => ({
  gid,
  status: 'active',
  name,
  dir: '/downloads',
  totalLength: 100,
  completedLength: 50,
  downloadSpeed: 10,
  uploadSpeed: 0,
  progress: 50,
  connections: 2,
  isBt: false,
  errorCode: '',
  errorMessage: '',
  files: [],
});

/** 构建通知 */
const buildNotification = (
  id: number,
  gid: string,
): NotificationRecord => ({
  id,
  sourceKey: `source-${id}`,
  category: 'task-complete',
  severity: 'info',
  title: `通知 ${id}`,
  body: '完成',
  gid,
  isRead: false,
  silent: false,
  createTime: 1000 + id,
});

describe('任务/历史/通知隔离', () => {
  let tempDir = '';
  let server: http.Server | null = null;
  let port = 0;
  let runtime: HeadlessAuthRuntime;
  let alice: { token: string; id: string };
  let bob: { token: string; id: string };
  let config: HeadlessServerConfig;
  let fake: ReturnType<typeof createFakeCore>;
  let historyFake: ReturnType<typeof createFakeHistory>;
  let deviceTokens: ReturnType<typeof createDeviceTokenStore>;
  const taskA = buildTask('aaaaaaaaaaaaaaaa', 'alice.zip');
  const taskB = buildTask('bbbbbbbbbbbbbbbb', 'bob.zip');
  const taskLegacy = buildTask('cccccccccccccccc', 'legacy.zip');

  beforeEach(async () => {
    tempDir = mkdtempSync(path.join(os.tmpdir(), 'yuna-isolation-'));
    config = loadServerConfig({
      env: {
        YUNA_DATA_DIR: tempDir,
        YUNA_AUTH_TOKEN: 'secret-token',
        YUNA_AUTH_DOWNLOADER_GROUPS: 'developers',
      },
      cwd: tempDir,
    });
    runtime = createHeadlessAuthRuntime(config.auth);
    const aliceSession = runtime.issueSession({
      provider: 'ldap',
      subject: 'alice',
      username: 'alice',
      displayName: 'Alice',
      email: 'alice@example.com',
      groups: ['developers'],
    });
    const bobSession = runtime.issueSession({
      provider: 'ldap',
      subject: 'bob',
      username: 'bob',
      displayName: 'Bob',
      email: '',
      groups: [],
    });
    alice = { token: aliceSession.token, id: aliceSession.principal.id };
    bob = { token: bobSession.token, id: bobSession.principal.id };
    expect(aliceSession.principal.roles).toEqual(['downloader']);
    expect(bobSession.principal.roles).toEqual(['viewer']);
    runtime.ownership.claim(taskA.gid, aliceSession.principal);
    runtime.ownership.claim(taskB.gid, bobSession.principal);

    fake = createFakeCore();
    fake.listTasks.mockImplementation(async () => [taskA, taskB, taskLegacy]);
    fake.getTask.mockImplementation(async (gid: string) => {
      const found = [taskA, taskB, taskLegacy].find((item) => item.gid === gid);
      if (!found) {
        throw new Error('not found');
      }
      return found;
    });
    historyFake = createFakeHistory();
    historyFake.listHistory.mockImplementation(async (query) => ({
      tasks: [taskA, taskB, taskLegacy],
      total: 3,
      offset: query.offset,
      limit: query.limit,
      status: query.status,
      from: query.from,
      to: query.to,
      degraded: false,
    }));
    historyFake.listNotifications.mockImplementation(async (query) => ({
      notifications: [
        buildNotification(1, taskA.gid),
        buildNotification(2, taskB.gid),
      ],
      total: 2,
      unread: 2,
      offset: query.offset,
      limit: query.limit,
      degraded: false,
    }));
    historyFake.countUnread.mockImplementation(async () => 2);

    deviceTokens = createDeviceTokenStore(config.deviceTokensFile);
    deviceTokens.load();
    const app = createApp({
      config,
      core: fake.core,
      auth: {
        operatorToken: 'secret-token',
        deviceTokens,
        pairing: createPairingService({ store: deviceTokens }),
      },
      history: historyFake.history,
      headlessAuth: runtime,
    });
    server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server?.listen(0, '127.0.0.1', () => resolve());
    });
    port = (server.address() as AddressInfo).port;
  });

  afterEach(async () => {
    if (server) {
      await new Promise<void>((resolve) => server?.close(() => resolve()));
      server = null;
    }
    rmSync(tempDir, { recursive: true, force: true });
  });

  /** Alice 请求头 */
  const aliceHeaders = (): Record<string, string> => ({
    cookie: `${config.auth.cookie.name}=${alice.token}`,
  });

  /** Bob 请求头 */
  const bobHeaders = (): Record<string, string> => ({
    cookie: `${config.auth.cookie.name}=${bob.token}`,
  });

  it('任务列表按归属过滤，操作员可跨用户', async () => {
    const aliceList = await request(port, '/api/tasks', {
      headers: aliceHeaders(),
    });
    expect(aliceList.status).toBe(200);
    expect(
      (aliceList.body?.tasks as TaskDto[]).map((item) => item.gid),
    ).toEqual([taskA.gid]);

    const bobList = await request(port, '/api/tasks', {
      headers: bobHeaders(),
    });
    expect(
      (bobList.body?.tasks as TaskDto[]).map((item) => item.gid),
    ).toEqual([taskB.gid]);

    const operatorList = await request(port, '/api/tasks', {
      headers: OPERATOR,
    });
    expect((operatorList.body?.tasks as TaskDto[]).map((item) => item.gid)).toEqual([
      taskA.gid,
      taskB.gid,
      taskLegacy.gid,
    ]);
  });

  it('越权访问任务详情被拒绝并记录审计', async () => {
    const denied = await request(port, `/api/tasks/${taskB.gid}`, {
      headers: aliceHeaders(),
    });
    expect(denied.status).toBe(403);
    expect(
      (denied.body?.error as { code?: string } | undefined)?.code,
    ).toBe('PERMISSION_DENIED');
    const own = await request(port, `/api/tasks/${taskA.gid}`, {
      headers: aliceHeaders(),
    });
    expect(own.status).toBe(200);
    await new Promise((resolve) => setTimeout(resolve, 20));
    const audit = await runtime.audit.query({
      offset: 0,
      limit: 10,
      action: 'permission.denied',
      outcome: null,
      principalId: null,
      from: null,
      to: null,
    });
    expect(audit.total).toBeGreaterThan(0);
  });

  it('只读角色不能写任务，下载者新任务归属自身', async () => {
    const denied = await request(port, '/api/tasks', {
      method: 'POST',
      headers: bobHeaders(),
      body: { uris: ['https://example.com/b.zip'] },
    });
    expect(denied.status).toBe(403);

    const created = await request(port, '/api/tasks', {
      method: 'POST',
      headers: aliceHeaders(),
      body: { uris: ['https://example.com/a.zip'] },
    });
    expect(created.status).toBe(201);
    const gids = created.body?.gids as string[];
    expect(runtime.ownership.get(gids[0])?.ownerId).toBe(alice.id);
  });

  it('全局操作仅操作员或管理员可执行', async () => {
    const denied = await request(port, '/api/tasks/pause-all', {
      method: 'POST',
      headers: aliceHeaders(),
    });
    expect(denied.status).toBe(403);
    const allowed = await request(port, '/api/tasks/pause-all', {
      method: 'POST',
      headers: OPERATOR,
    });
    expect(allowed.status).toBe(200);
  });

  it('历史与通知按归属过滤', async () => {
    const aliceHistory = await request(port, '/api/history', {
      headers: aliceHeaders(),
    });
    expect(aliceHistory.status).toBe(200);
    expect(
      (aliceHistory.body?.tasks as TaskDto[]).map((item) => item.gid),
    ).toEqual([taskA.gid]);

    const operatorHistory = await request(port, '/api/history', {
      headers: OPERATOR,
    });
    expect(
      (operatorHistory.body?.tasks as TaskDto[]).map((item) => item.gid),
    ).toEqual([taskA.gid, taskB.gid, taskLegacy.gid]);

    const aliceNotifications = await request(port, '/api/notifications', {
      headers: aliceHeaders(),
    });
    expect(aliceNotifications.status).toBe(200);
    expect(
      (aliceNotifications.body?.notifications as Array<{ gid: string }>).map(
        (item) => item.gid,
      ),
    ).toEqual([taskA.gid]);

    const denied = await request(port, '/api/notifications/2/read', {
      method: 'POST',
      headers: aliceHeaders(),
    });
    expect(denied.status).toBe(404);

    const allowed = await request(port, '/api/notifications/1/read', {
      method: 'POST',
      headers: aliceHeaders(),
    });
    expect(allowed.status).toBe(200);
  });

  it('会话可撤销，撤销后请求失效', async () => {
    const sessions = await request(port, '/api/auth/sessions', {
      headers: aliceHeaders(),
    });
    expect(sessions.status).toBe(200);
    const sessionId = (
      sessions.body?.sessions as Array<{ id: string; current: boolean }>
    ).find((item) => item.current)?.id;
    expect(sessionId).toBeTruthy();
    const revoked = await request(port, `/api/auth/sessions/${sessionId}`, {
      method: 'DELETE',
      headers: aliceHeaders(),
    });
    expect(revoked.status).toBe(200);
    const after = await request(port, '/api/tasks', {
      headers: aliceHeaders(),
    });
    expect(after.status).toBe(401);
  });

  it('设备令牌仅能管理自身任务，且与 OIDC/LDAP 会话互不混淆', async () => {
    const issued = deviceTokens.issue({ name: 'paired-device' });
    const headers = { authorization: `Bearer ${issued.token}` };
    fake.addTasks.mockResolvedValueOnce(['dddddddddddddddd']);
    const created = await request(port, '/api/tasks', {
      method: 'POST',
      headers,
      body: { uris: ['https://example.com/device.zip'] },
    });
    expect(created.status).toBe(201);
    expect(runtime.ownership.get('dddddddddddddddd')?.ownerId).toBe(
      'device:paired',
    );
    fake.listTasks.mockResolvedValueOnce([
      { ...taskA, gid: 'dddddddddddddddd', name: 'device.zip' },
    ]);
    const list = await request(port, '/api/tasks', { headers });
    expect(list.status).toBe(200);
    expect((list.body?.tasks as TaskDto[]).length).toBe(1);
    const settings = await request(port, '/api/settings', { headers });
    expect(settings.status).toBe(403);
    const session = await request(port, '/api/auth/session', { headers });
    expect(session.status).toBe(200);
    expect(
      (session.body?.principal as { kind?: string } | undefined)?.kind,
    ).toBe('device');
    expect(
      (session.body?.principal as { roles?: string[] } | undefined)?.roles,
    ).toEqual(['downloader']);
  });

  it('禁用用户后吊销其会话并拒绝后续登录', async () => {
    const disabled = await request(port, `/api/users/${bob.id}/disable`, {
      method: 'POST',
      headers: OPERATOR,
    });
    expect(disabled.status).toBe(200);
    const after = await request(port, '/api/tasks', {
      headers: bobHeaders(),
    });
    expect(after.status).toBe(401);
  });
});
