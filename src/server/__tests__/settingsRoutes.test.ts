/**
 * @jest-environment node
 */
import type http from 'node:http';
import { createDefaultSettings } from '../core/settings';
import type { TaskDto } from '../core/types';
import {
  authHeaders,
  request,
  startHarness,
} from './helpers/serverHarness';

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
    expect(response.body?.settings).toEqual(createDefaultSettings());
    expect(fake.getSettings).toHaveBeenCalledTimes(1);
  });

  it('写入代理与 Tracker 设置', async () => {
    const fake = await start();
    const response = await request(port, '/api/settings', {
      method: 'PUT',
      headers: authHeaders,
      body: {
        proxyUrl: 'socks5://127.0.0.1:1080',
        trackers: ['udp://tracker.example:6969/announce'],
      },
    });
    expect(response.status).toBe(200);
    expect(response.body?.settings).toEqual({
      ...createDefaultSettings(),
      proxyUrl: 'socks5://127.0.0.1:1080',
      trackers: ['udp://tracker.example:6969/announce'],
    });
    expect(fake.updateSettings).toHaveBeenCalledWith({
      proxyUrl: 'socks5://127.0.0.1:1080',
      trackers: ['udp://tracker.example:6969/announce'],
    });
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
    expect(response.body?.settings).toEqual(createDefaultSettings());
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
    const defaults = createDefaultSettings();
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

  it('同步 Tracker 列表', async () => {
    const fake = await start();
    const response = await request(port, '/api/trackers/sync', {
      method: 'POST',
      headers: authHeaders,
      body: { url: 'https://example.com/trackers.txt' },
    });
    expect(response.status).toBe(200);
    expect(response.body?.settings).toEqual({
      ...createDefaultSettings(),
      trackers: ['udp://tracker.example:6969/announce'],
    });
    expect(fake.syncTrackers).toHaveBeenCalledWith(
      'https://example.com/trackers.txt',
    );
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
