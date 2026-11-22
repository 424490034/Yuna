/**
 * @jest-environment node
 */
import type http from 'node:http';
import {
  createDefaultSettings,
  type ServerSettings,
} from '../core/settings';
import type { TaskDto } from '../core/types';
import {
  authHeaders,
  request,
  startHarness,
} from './helpers/serverHarness';

/**
 * 构造与路由一致的脱敏设置
 * @param settings 原始设置
 * @returns 不含密码的响应设置
 */
type RedactedSettings = Omit<ServerSettings, 'proxyPassword'> & {
  proxyPasswordConfigured: boolean;
};

const redactSettings = (settings: ServerSettings): RedactedSettings => {
  const { proxyPassword, ...safe } = settings;
  return { ...safe, proxyPasswordConfigured: Boolean(proxyPassword) };
};

/** 当前测试服务 */
let server: http.Server | null = null;
/** 当前测试端口 */
let port = 0;

describe('settings and history routes', () => {
  afterEach(async () => {
    if (server) {
      await new Promise<void>((resolve) => server?.close(() => resolve()));
      server = null;
    }
  });

  /**
   * 启动服务并记录实例
   * @returns 测试句柄
   */
  const start = async () => {
    const harness = await startHarness();
    server = harness.server;
    port = harness.port;
    return harness;
  };

  it('设置、同步与历史接口强制鉴权', async () => {
    await start();
    const routes: Array<{ method: string; path: string }> = [
      { method: 'GET', path: '/api/settings' },
      { method: 'PUT', path: '/api/settings' },
      { method: 'POST', path: '/api/trackers/sync' },
      { method: 'GET', path: '/api/trackers' },
      { method: 'PUT', path: '/api/trackers/blacklist' },
      { method: 'PUT', path: '/api/trackers/settings' },
      { method: 'POST', path: '/api/trackers/probe' },
      { method: 'GET', path: '/api/history' },
    ];
    for (const route of routes) {
      const response = await request(port, route.path, {
        method: route.method,
      });
      expect(response.status).toBe(401);
    }
  });

  it('读取默认设置', async () => {
    const fake = await start();
    const response = await request(port, '/api/settings', {
      headers: authHeaders,
    });
    expect(response.status).toBe(200);
    expect(response.body?.settings).toEqual(redactSettings(createDefaultSettings()));
    expect(fake.getSettings).toHaveBeenCalledTimes(1);
  });

  it('写入代理与 Tracker 设置', async () => {
    const fake = await start();
    const response = await request(port, '/api/settings', {
      method: 'PUT',
      headers: authHeaders,
      body: {
        proxyUrl: 'http://127.0.0.1:7890',
        noProxy: 'localhost,192.168.1.0/24',
        trackers: ['udp://tracker.example:6969/announce'],
      },
    });
    expect(response.status).toBe(200);
    expect(response.body?.settings).toEqual({
      ...redactSettings(createDefaultSettings()),
      proxyUrl: 'http://127.0.0.1:7890',
      noProxy: 'localhost,192.168.1.0/24',
      trackers: ['udp://tracker.example:6969/announce'],
    });
    expect(fake.updateSettings).toHaveBeenCalledWith({
      proxyUrl: 'http://127.0.0.1:7890',
      noProxy: 'localhost,192.168.1.0/24',
      trackers: ['udp://tracker.example:6969/announce'],
    });
  });

  it('代理密码不回传，读写均拆分账号密码', async () => {
    const fake = await start();
    const write = await request(port, '/api/settings', {
      method: 'PUT',
      headers: authHeaders,
      body: {
        proxyUrl: 'http://user:pass@127.0.0.1:7890',
        proxyUsername: 'user',
        proxyPassword: 'next-pass',
      },
    });
    expect(write.status).toBe(200);
    expect(write.body?.settings).toMatchObject({
      proxyUrl: 'http://127.0.0.1:7890',
      proxyUsername: 'user',
      proxyPasswordConfigured: true,
    });
    expect(write.body?.settings).not.toHaveProperty('proxyPassword');
    expect(fake.updateSettings).toHaveBeenCalledWith({
      proxyUrl: 'http://user:pass@127.0.0.1:7890',
      proxyUsername: 'user',
      proxyPassword: 'next-pass',
    });

    const read = await request(port, '/api/settings', {
      headers: authHeaders,
    });
    expect(read.status).toBe(200);
    expect(read.body?.settings).toMatchObject({
      proxyUrl: 'http://127.0.0.1:7890',
      proxyUsername: 'user',
      proxyPasswordConfigured: true,
    });
    expect(read.body?.settings).not.toHaveProperty('proxyPassword');
  });

  it('允许清空代理与 Tracker', async () => {
    const fake = await start();
    await request(port, '/api/settings', {
      method: 'PUT',
      headers: authHeaders,
      body: {
        proxyUrl: 'http://127.0.0.1:7890',
        trackers: ['udp://tracker.example:6969/announce'],
      },
    });
    const response = await request(port, '/api/settings', {
      method: 'PUT',
      headers: authHeaders,
      body: { proxyUrl: '', trackers: [] },
    });
    expect(response.status).toBe(200);
    expect(response.body?.settings).toEqual(redactSettings(createDefaultSettings()));
    expect(fake.updateSettings).toHaveBeenLastCalledWith({
      proxyUrl: '',
      trackers: [],
    });
  });

  it('拒绝非法代理与 Tracker 入参', async () => {
    await start();
    const invalidProxy = await request(port, '/api/settings', {
      method: 'PUT',
      headers: authHeaders,
      body: { proxyUrl: 'ftp://127.0.0.1:21' },
    });
    expect(invalidProxy.status).toBe(400);
    expect(
      (invalidProxy.body?.error as { code?: string } | undefined)?.code,
    ).toBe('INVALID_PROXY');

    const invalidNoProxy = await request(port, '/api/settings', {
      method: 'PUT',
      headers: authHeaders,
      body: { noProxy: 'http://127.0.0.1' },
    });
    expect(invalidNoProxy.status).toBe(400);
    expect(
      (invalidNoProxy.body?.error as { code?: string } | undefined)?.code,
    ).toBe('INVALID_PROXY');

    const invalidTracker = await request(port, '/api/settings', {
      method: 'PUT',
      headers: authHeaders,
      body: { trackers: ['ftp://tracker.example/announce'] },
    });
    expect(invalidTracker.status).toBe(400);

    const invalidType = await request(port, '/api/settings', {
      method: 'PUT',
      headers: authHeaders,
      body: { trackers: 'not-an-array' },
    });
    expect(invalidType.status).toBe(400);
    expect(
      (invalidType.body?.error as { code?: string } | undefined)?.code,
    ).toBe('INVALID_BODY');
  });

  it('写入通知偏好并回填默认字段', async () => {
    const fake = await start();
    const response = await request(port, '/api/settings', {
      method: 'PUT',
      headers: authHeaders,
      body: {
        notifications: { enabled: false, silent: true },
      },
    });
    expect(response.status).toBe(200);
    const defaults = redactSettings(createDefaultSettings());
    expect(response.body?.settings).toEqual({
      ...defaults,
      notifications: {
        ...defaults.notifications,
        enabled: false,
        silent: true,
      },
    });
    expect(fake.updateSettings).toHaveBeenLastCalledWith({
      notifications: { enabled: false, silent: true },
    });
  });

  it('写入分类通知偏好与聚合时长', async () => {
    const fake = await start();
    const response = await request(port, '/api/settings', {
      method: 'PUT',
      headers: authHeaders,
      body: {
        notifications: {
          system: false,
          plugin: false,
          silent: true,
          durationSec: 30,
        },
      },
    });
    expect(response.status).toBe(200);
    const defaults = redactSettings(createDefaultSettings());
    expect(response.body?.settings).toEqual({
      ...defaults,
      notifications: {
        ...defaults.notifications,
        system: false,
        plugin: false,
        silent: true,
        durationSec: 30,
      },
    });
    expect(fake.updateSettings).toHaveBeenLastCalledWith({
      notifications: {
        system: false,
        plugin: false,
        silent: true,
        durationSec: 30,
      },
    });
  });

  it('拒绝非法通知偏好', async () => {
    await start();
    const response = await request(port, '/api/settings', {
      method: 'PUT',
      headers: authHeaders,
      body: { notifications: { enabled: 'yes' } },
    });
    expect(response.status).toBe(400);
    expect(
      (response.body?.error as { code?: string } | undefined)?.code,
    ).toBe('INVALID_NOTIFICATIONS');
  });

  it('拒绝非法通知聚合时长与分类字段', async () => {
    await start();
    const invalidDurations = [0, -5, 1.5, 86401];
    for (const durationSec of invalidDurations) {
      const response = await request(port, '/api/settings', {
        method: 'PUT',
        headers: authHeaders,
        body: { notifications: { durationSec } },
      });
      expect(response.status).toBe(400);
      expect(
        (response.body?.error as { code?: string } | undefined)?.code,
      ).toBe('INVALID_NOTIFICATIONS');
    }
    const invalidPlugin = await request(port, '/api/settings', {
      method: 'PUT',
      headers: authHeaders,
      body: { notifications: { plugin: 'yes' } },
    });
    expect(invalidPlugin.status).toBe(400);
    expect(
      (invalidPlugin.body?.error as { code?: string } | undefined)?.code,
    ).toBe('INVALID_NOTIFICATIONS');
  });

  it('写入静默时段与未读策略', async () => {
    const fake = await start();
    const response = await request(port, '/api/settings', {
      method: 'PUT',
      headers: authHeaders,
      body: {
        notifications: {
          silentHours: { enabled: true, start: '23:00', end: '06:30' },
          unreadPolicy: { byDefault: false, silentUnread: false },
        },
      },
    });
    expect(response.status).toBe(200);
    const defaults = redactSettings(createDefaultSettings());
    expect(response.body?.settings).toEqual({
      ...defaults,
      notifications: {
        ...defaults.notifications,
        silentHours: { enabled: true, start: '23:00', end: '06:30' },
        unreadPolicy: { byDefault: false, silentUnread: false },
      },
    });
    expect(fake.updateSettings).toHaveBeenLastCalledWith({
      notifications: {
        silentHours: { enabled: true, start: '23:00', end: '06:30' },
        unreadPolicy: { byDefault: false, silentUnread: false },
      },
    });
  });

  it('拒绝非法静默时段入参', async () => {
    await start();
    const cases = ['24:00', '7:00', '07:60', '', 730];
    for (const start of cases) {
      const response = await request(port, '/api/settings', {
        method: 'PUT',
        headers: authHeaders,
        body: { notifications: { silentHours: { start } } },
      });
      expect(response.status).toBe(400);
      expect(
        (response.body?.error as { code?: string } | undefined)?.code,
      ).toBe('INVALID_NOTIFICATIONS');
    }
  });

  it('同步 Tracker 列表', async () => {
    const fake = await start();
    const response = await request(port, '/api/trackers/sync', {
      method: 'POST',
      headers: authHeaders,
      body: { url: 'https://example.com/trackers.txt' },
    });
    expect(response.status).toBe(200);
    expect(response.body?.settings).toEqual({
      ...redactSettings(createDefaultSettings()),
      trackers: ['udp://tracker.example:6969/announce'],
    });
    expect(fake.syncTrackers).toHaveBeenCalledWith(
      'https://example.com/trackers.txt',
    );
  });

  it('同步接口支持 sourceUrl 别名', async () => {
    const fake = await start();
    const response = await request(port, '/api/trackers/sync', {
      method: 'POST',
      headers: authHeaders,
      body: { sourceUrl: 'https://example.com/trackers.txt' },
    });
    expect(response.status).toBe(200);
    expect(fake.syncTrackers).toHaveBeenCalledWith(
      'https://example.com/trackers.txt',
    );
  });

  it('查询 Tracker 状态并更新黑名单与选项', async () => {
    await start();
    const status = await request(port, '/api/trackers', {
      headers: authHeaders,
    });
    expect(status.status).toBe(200);
    expect(status.body?.trackers).toEqual([]);
    expect(status.body?.effective).toEqual([]);
    expect(status.body?.blacklist).toEqual([]);
    expect(status.body?.lastSyncAt).toBeNull();

    const blacklist = await request(port, '/api/trackers/blacklist', {
      method: 'PUT',
      headers: authHeaders,
      body: { blacklist: ['udp://tracker.example:6969/announce'] },
    });
    expect(blacklist.status).toBe(200);
    expect(blacklist.body?.blacklist).toEqual([
      'udp://tracker.example:6969/announce',
    ]);

    const settings = await request(port, '/api/trackers/settings', {
      method: 'PUT',
      headers: authHeaders,
      body: {
        sourceUrl: 'https://example.com/trackers.txt',
        probeEnabled: false,
        autoSyncHours: 12,
        minSuccessRate: 0.8,
      },
    });
    expect(settings.status).toBe(200);
    expect(settings.body?.settings).toMatchObject({
      sourceUrl: 'https://example.com/trackers.txt',
      probeEnabled: false,
      autoSyncHours: 12,
      minSuccessRate: 0.8,
    });

    const probe = await request(port, '/api/trackers/probe', {
      method: 'POST',
      headers: authHeaders,
    });
    expect(probe.status).toBe(200);
  });

  it('Tracker 接口拒绝非法入参', async () => {
    await start();
    const invalidBlacklist = await request(
      port,
      '/api/trackers/blacklist',
      {
        method: 'PUT',
        headers: authHeaders,
        body: { blacklist: 'not-an-array' },
      },
    );
    expect(invalidBlacklist.status).toBe(400);
    expect(
      (invalidBlacklist.body?.error as { code?: string } | undefined)?.code,
    ).toBe('INVALID_BODY');

    const missingBlacklist = await request(
      port,
      '/api/trackers/blacklist',
      {
        method: 'PUT',
        headers: authHeaders,
        body: {},
      },
    );
    expect(missingBlacklist.status).toBe(400);
    expect(
      (missingBlacklist.body?.error as { code?: string } | undefined)?.code,
    ).toBe('INVALID_BODY');

    const emptySettings = await request(port, '/api/trackers/settings', {
      method: 'PUT',
      headers: authHeaders,
      body: {},
    });
    expect(emptySettings.status).toBe(400);

    const invalidSource = await request(port, '/api/trackers/settings', {
      method: 'PUT',
      headers: authHeaders,
      body: { sourceUrl: 'ftp://tracker.example/list' },
    });
    expect(invalidSource.status).toBe(400);
    expect(
      (invalidSource.body?.error as { code?: string } | undefined)?.code,
    ).toBe('INVALID_TRACKER_URL');

    const invalidHours = await request(port, '/api/trackers/settings', {
      method: 'PUT',
      headers: authHeaders,
      body: { autoSyncHours: -1 },
    });
    expect(invalidHours.status).toBe(400);
  });

  it('同步接口拒绝缺失地址', async () => {
    await start();
    const response = await request(port, '/api/trackers/sync', {
      method: 'POST',
      headers: authHeaders,
      body: {},
    });
    expect(response.status).toBe(400);
    expect(
      (response.body?.error as { code?: string } | undefined)?.code,
    ).toBe('INVALID_BODY');
  });

  it('历史记录按分页参数返回任务', async () => {
    const fake = await start();
    const response = await request(port, '/api/history?offset=5&limit=3', {
      headers: authHeaders,
    });
    expect(response.status).toBe(200);
    const tasks = response.body?.tasks as TaskDto[];
    expect(tasks).toHaveLength(1);
    expect(tasks[0].gid).toBe('0123456789abcdef');
    expect(fake.listHistory).toHaveBeenCalledWith({
      status: 'all',
      offset: 5,
      limit: 3,
      from: null,
      to: null,
    });
  });

  it('历史记录拒绝非法分页参数', async () => {
    await start();
    const zeroLimit = await request(port, '/api/history?limit=0', {
      headers: authHeaders,
    });
    expect(zeroLimit.status).toBe(400);
    const tooLarge = await request(port, '/api/history?limit=999', {
      headers: authHeaders,
    });
    expect(tooLarge.status).toBe(400);
  });
});
