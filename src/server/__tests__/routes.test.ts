/**
 * @jest-environment node
 */
import type http from 'node:http';
import type { ServerConfig, TaskDto } from '../core/types';
import {
  authHeaders,
  request,
  startHarness,
} from './helpers/serverHarness';

/** 当前测试服务 */
let server: http.Server | null = null;
/** 当前测试端口 */
let port = 0;

describe('headless server routes', () => {
  afterEach(async () => {
    if (server) {
      await new Promise<void>((resolve) => server?.close(() => resolve()));
      server = null;
    }
  });

  /**
   * 启动服务并记录实例
   * @param overrides 配置覆盖
   * @returns 测试句柄
   */
  const start = async (overrides: Partial<ServerConfig> = {}) => {
    const harness = await startHarness(overrides);
    server = harness.server;
    port = harness.port;
    return harness;
  };

  it('健康检查无需鉴权', async () => {
    await start();
    const response = await request(port, '/api/health');
    expect(response.status).toBe(200);
    expect(response.body?.status).toBe('ok');
    expect(response.body?.app).toBe('yuna-headless-server');
  });

  it('配置接口强制鉴权且不泄露密钥', async () => {
    await start();
    const unauthorized = await request(port, '/api/config');
    expect(unauthorized.status).toBe(401);
    expect(
      (unauthorized.body?.error as { code?: string } | undefined)?.code,
    ).toBe('UNAUTHORIZED');

    const wrong = await request(port, '/api/config', {
      headers: { authorization: 'Bearer wrong-token' },
    });
    expect(wrong.status).toBe(401);

    const response = await request(port, '/api/config', {
      headers: authHeaders,
    });
    expect(response.status).toBe(200);
    expect(JSON.stringify(response.body)).not.toContain('rpc-secret');
    expect(
      (response.body?.aria2 as { secretConfigured?: boolean } | undefined)
        ?.secretConfigured,
    ).toBe(true);
  });

  it('任务列表返回映射后的任务', async () => {
    const fake = await start();
    const response = await request(port, '/api/tasks?status=active', {
      headers: authHeaders,
    });
    expect(response.status).toBe(200);
    const tasks = response.body?.tasks as TaskDto[];
    expect(tasks).toHaveLength(1);
    expect(tasks[0].name).toBe('file.zip');
    expect(fake.listTasks).toHaveBeenCalledWith({
      status: 'active',
      offset: 0,
      limit: 50,
    });
  });

  it('添加任务校验入参并透传目录', async () => {
    const fake = await start();
    const response = await request(port, '/api/tasks', {
      method: 'POST',
      headers: authHeaders,
      body: {
        uris: ['https://example.com/a.zip'],
        dir: '/downloads',
        options: { 'max-tries': '3' },
      },
    });
    expect(response.status).toBe(201);
    expect(response.body?.gids).toEqual(['0123456789abcdef']);
    expect(fake.addTasks).toHaveBeenCalledWith({
      uris: ['https://example.com/a.zip'],
      dir: '/downloads',
      out: undefined,
      options: { 'max-tries': '3' },
    });
  });

  it('拒绝空地址与非法 GID', async () => {
    await start();
    const empty = await request(port, '/api/tasks', {
      method: 'POST',
      headers: authHeaders,
      body: { uris: [] },
    });
    expect(empty.status).toBe(400);
    expect(
      (empty.body?.error as { code?: string } | undefined)?.code,
    ).toBe('INVALID_URI_LIST');

    const invalidGid = await request(port, '/api/tasks/not-a-gid/cancel', {
      method: 'POST',
      headers: authHeaders,
    });
    expect(invalidGid.status).toBe(400);

    const invalidPause = await request(port, '/api/tasks/not-a-gid/pause', {
      method: 'POST',
      headers: authHeaders,
    });
    expect(invalidPause.status).toBe(400);

    const invalidRemove = await request(port, '/api/tasks/not-a-gid', {
      method: 'DELETE',
      headers: authHeaders,
    });
    expect(invalidRemove.status).toBe(400);
  });

  it('取消任务调用核心并返回结果', async () => {
    const fake = await start();
    const response = await request(
      port,
      '/api/tasks/0123456789abcdef/cancel',
      { method: 'POST', headers: authHeaders },
    );
    expect(response.status).toBe(200);
    expect(response.body?.cancelled).toBe(true);
    expect(fake.cancelTask).toHaveBeenCalledWith('0123456789abcdef');
  });

  it('暂停、恢复和删除任务', async () => {
    const fake = await start();
    const pause = await request(
      port,
      '/api/tasks/0123456789abcdef/pause',
      { method: 'POST', headers: authHeaders },
    );
    const resume = await request(
      port,
      '/api/tasks/0123456789abcdef/resume',
      { method: 'POST', headers: authHeaders },
    );
    const remove = await request(port, '/api/tasks/0123456789abcdef', {
      method: 'DELETE',
      headers: authHeaders,
    });

    expect(pause.status).toBe(200);
    expect(pause.body?.paused).toBe(true);
    expect(resume.status).toBe(200);
    expect(resume.body?.resumed).toBe(true);
    expect(remove.status).toBe(200);
    expect(remove.body?.removed).toBe(true);
    expect(fake.pauseTask).toHaveBeenCalledWith('0123456789abcdef');
    expect(fake.resumeTask).toHaveBeenCalledWith('0123456789abcdef');
    expect(fake.removeTask).toHaveBeenCalledWith('0123456789abcdef');
  });

  it('全局暂停、恢复和清理已停止任务', async () => {
    const fake = await start();
    const pauseAll = await request(port, '/api/tasks/pause-all', {
      method: 'POST',
      headers: authHeaders,
    });
    const resumeAll = await request(port, '/api/tasks/resume-all', {
      method: 'POST',
      headers: authHeaders,
    });
    const clearStopped = await request(port, '/api/tasks/clear-stopped', {
      method: 'POST',
      headers: authHeaders,
    });

    expect(pauseAll.status).toBe(200);
    expect(pauseAll.body?.paused).toBe(true);
    expect(resumeAll.status).toBe(200);
    expect(resumeAll.body?.resumed).toBe(true);
    expect(clearStopped.status).toBe(200);
    expect(clearStopped.body?.cleared).toBe(true);
    expect(fake.pauseAll).toHaveBeenCalledTimes(1);
    expect(fake.resumeAll).toHaveBeenCalledTimes(1);
    expect(fake.clearStopped).toHaveBeenCalledTimes(1);
  });

  it('返回全局下载统计', async () => {
    const fake = await start();
    const response = await request(port, '/api/stats', {
      headers: authHeaders,
    });
    expect(response.status).toBe(200);
    expect(response.body?.stats).toEqual({
      downloadSpeed: 1024,
      uploadSpeed: 32,
      numActive: 2,
      numWaiting: 3,
      numStopped: 4,
      numStoppedTotal: 5,
    });
    expect(fake.getStats).toHaveBeenCalledTimes(1);
  });

  it('本机回环允许免密访问', async () => {
    await start({ authToken: '' });
    const response = await request(port, '/api/tasks');
    expect(response.status).toBe(200);
  });

  it('非回环且无令牌时拒绝访问', async () => {
    await start({ authToken: '', bindLoopback: false });
    const response = await request(port, '/api/tasks');
    expect(response.status).toBe(503);
  });

  it('处理非法 JSON 与未知路由', async () => {
    await start();
    const invalidJson = await request(port, '/api/tasks', {
      method: 'POST',
      headers: authHeaders,
      rawBody: '{',
    });
    expect(invalidJson.status).toBe(400);
    expect(
      (invalidJson.body?.error as { code?: string } | undefined)?.code,
    ).toBe('INVALID_JSON');

    const notFound = await request(port, '/api/unknown', {
      headers: authHeaders,
    });
    expect(notFound.status).toBe(404);
  });
});
