/**
 * @jest-environment node
 */
import type http from 'node:http';
import { HttpError } from '../core/errors';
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
    expect(response.body?.total).toBe(2);
    expect(response.body?.query).toEqual({
      status: 'active',
      offset: 0,
      limit: 50,
    });
    expect(fake.listTasks).toHaveBeenCalledWith({
      status: 'active',
      offset: 0,
      limit: 50,
    });
  });

  it('任务列表透传分页参数并返回状态总数', async () => {
    const fake = await start();
    const response = await request(
      port,
      '/api/tasks?status=waiting&offset=20&limit=20',
      { headers: authHeaders },
    );
    expect(response.status).toBe(200);
    expect(response.body?.total).toBe(3);
    expect(response.body?.query).toEqual({
      status: 'waiting',
      offset: 20,
      limit: 20,
    });
    expect(fake.listTasks).toHaveBeenCalledWith({
      status: 'waiting',
      offset: 20,
      limit: 20,
    });
  });

  it('任务列表拒绝非法分页参数', async () => {
    await start();
    const response = await request(port, '/api/tasks?offset=-1', {
      headers: authHeaders,
    });
    expect(response.status).toBe(400);
    expect(
      (response.body?.error as { code?: string } | undefined)?.code,
    ).toBe('INVALID_QUERY');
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

  it('返回单个任务详情', async () => {
    const fake = await start();
    const response = await request(port, '/api/tasks/0123456789abcdef', {
      headers: authHeaders,
    });
    expect(response.status).toBe(200);
    const detail = response.body?.task as TaskDto;
    expect(detail.gid).toBe('0123456789abcdef');
    expect(detail.name).toBe('file.zip');
    expect(fake.getTask).toHaveBeenCalledWith('0123456789abcdef');
  });

  it('返回任务检查器详情', async () => {
    const fake = await start();
    const response = await request(
      port,
      '/api/tasks/0123456789abcdef/inspector',
      { headers: authHeaders },
    );
    expect(response.status).toBe(200);
    const detail = response.body?.task as TaskDto;
    expect(detail.gid).toBe('0123456789abcdef');
    expect(detail.trackers).toHaveLength(1);
    expect(detail.peers).toHaveLength(1);
    expect(detail.servers).toHaveLength(1);
    expect(detail.options).toEqual({ 'max-tries': '3' });
    expect(detail.uris).toHaveLength(1);
    expect(detail.pieces?.numPieces).toBe(4);
    expect(fake.getTaskInspector).toHaveBeenCalledWith('0123456789abcdef');
  });

  it('任务检查器拒绝非法 GID 并映射 404', async () => {
    const fake = await start();
    const invalid = await request(port, '/api/tasks/not-a-gid/inspector', {
      headers: authHeaders,
    });
    expect(invalid.status).toBe(400);
    expect(
      (invalid.body?.error as { code?: string } | undefined)?.code,
    ).toBe('INVALID_GID');

    fake.getTaskInspector.mockRejectedValueOnce(
      new HttpError(404, 'TASK_NOT_FOUND', '任务不存在'),
    );
    const missing = await request(
      port,
      '/api/tasks/0123456789abcdef/inspector',
      { headers: authHeaders },
    );
    expect(missing.status).toBe(404);
    expect(
      (missing.body?.error as { code?: string } | undefined)?.code,
    ).toBe('TASK_NOT_FOUND');
  });

  it('任务详情存在时将 404 错误映射到响应', async () => {
    const fake = await start();
    fake.getTask.mockRejectedValueOnce(
      new HttpError(404, 'TASK_NOT_FOUND', '任务不存在'),
    );
    const response = await request(port, '/api/tasks/0123456789abcdef', {
      headers: authHeaders,
    });
    expect(response.status).toBe(404);
    expect(
      (response.body?.error as { code?: string } | undefined)?.code,
    ).toBe('TASK_NOT_FOUND');
  });

  it('查询详情时拒绝非法 GID', async () => {
    await start();
    const response = await request(port, '/api/tasks/not-a-gid', {
      headers: authHeaders,
    });
    expect(response.status).toBe(400);
    expect(
      (response.body?.error as { code?: string } | undefined)?.code,
    ).toBe('INVALID_GID');
  });

  it('为任务选择文件并去重后透传', async () => {
    const fake = await start();
    const response = await request(
      port,
      '/api/tasks/0123456789abcdef/select-files',
      {
        method: 'POST',
        headers: authHeaders,
        body: { indexes: [3, 1, 3] },
      },
    );
    expect(response.status).toBe(200);
    expect(response.body?.gid).toBe('0123456789abcdef');
    expect(response.body?.selected).toEqual([3, 1]);
    expect(fake.setTaskFiles).toHaveBeenCalledWith('0123456789abcdef', [3, 1]);
  });

  it('选择文件时拒绝非法索引', async () => {
    await start();
    const cases: unknown[] = [[], [0], [-1], [1.5], ['1'], null];
    for (const indexes of cases) {
      const response = await request(
        port,
        '/api/tasks/0123456789abcdef/select-files',
        {
          method: 'POST',
          headers: authHeaders,
          body: { indexes },
        },
      );
      expect(response.status).toBe(400);
    }
  });

  it('拒绝 aria2 不支持的逐文件优先级', async () => {
    await start();
    for (const priority of ['high', 'low', 'urgent']) {
      const response = await request(
        port,
        '/api/tasks/0123456789abcdef/select-files',
        {
          method: 'POST',
          headers: authHeaders,
          body: { indexes: [1], priority },
        },
      );
      expect(response.status).toBe(400);
      expect(
        (response.body?.error as { code?: string } | undefined)?.code,
      ).toBe('BT_FILE_PRIORITY_UNSUPPORTED');
    }
  });

  it('普通优先级按选择文件透传', async () => {
    const fake = await start();
    const response = await request(
      port,
      '/api/tasks/0123456789abcdef/select-files',
      {
        method: 'POST',
        headers: authHeaders,
        body: { indexes: [1], priority: 'normal' },
      },
    );
    expect(response.status).toBe(200);
    expect(fake.setTaskFiles).toHaveBeenCalledWith('0123456789abcdef', [1]);
  });

  it('选择文件时将 404 错误映射到响应', async () => {
    const fake = await start();
    fake.setTaskFiles.mockRejectedValueOnce(
      new HttpError(404, 'TASK_NOT_FOUND', '任务不存在'),
    );
    const response = await request(
      port,
      '/api/tasks/0123456789abcdef/select-files',
      {
        method: 'POST',
        headers: authHeaders,
        body: { indexes: [1] },
      },
    );
    expect(response.status).toBe(404);
    expect(
      (response.body?.error as { code?: string } | undefined)?.code,
    ).toBe('TASK_NOT_FOUND');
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

  it('添加种子与 Metalink 任务并拒绝混合来源', async () => {
    const fake = await start();
    const torrent = await request(port, '/api/tasks', {
      method: 'POST',
      headers: authHeaders,
      body: { torrent: 'ZDE6aW5mb2U=', dir: '/downloads' },
    });
    expect(torrent.status).toBe(201);
    expect(torrent.body?.mode).toBe('torrent');
    expect(fake.addTorrentTasks).toHaveBeenCalledWith({
      torrent: 'ZDE6aW5mb2U=',
      dir: '/downloads',
      uris: undefined,
      options: undefined,
      duplicatePolicy: undefined,
    });

    const metalink = await request(port, '/api/tasks', {
      method: 'POST',
      headers: authHeaders,
      body: { metalink: 'PG1ldGFsaW5rLz4=' },
    });
    expect(metalink.status).toBe(201);
    expect(metalink.body?.mode).toBe('metalink');
    expect(fake.addMetalinkTasks).toHaveBeenCalledWith({
      metalink: 'PG1ldGFsaW5rLz4=',
      dir: undefined,
      options: undefined,
    });

    const mixed = await request(port, '/api/tasks', {
      method: 'POST',
      headers: authHeaders,
      body: { torrent: 'ZDE6aW5mb2U=', metalink: 'PG1ldGFsaW5rLz4=' },
    });
    expect(mixed.status).toBe(400);
    expect(
      (mixed.body?.error as { code?: string } | undefined)?.code,
    ).toBe('MIXED_TASK_SOURCE');
  });

  it('批量任务接口透传并返回逐项结果', async () => {
    const fake = await start();
    const gids = ['1111111111111111', '2222222222222222'];

    const pause = await request(port, '/api/tasks/batch/pause', {
      method: 'POST',
      headers: authHeaders,
      body: { gids },
    });
    expect(pause.status).toBe(200);
    expect(fake.batchPause).toHaveBeenCalledWith(gids);

    const resume = await request(port, '/api/tasks/batch/resume', {
      method: 'POST',
      headers: authHeaders,
      body: { gids },
    });
    expect(resume.status).toBe(200);
    expect(fake.batchResume).toHaveBeenCalledWith(gids);

    const remove = await request(port, '/api/tasks/batch/remove', {
      method: 'POST',
      headers: authHeaders,
      body: { gids },
    });
    expect(remove.status).toBe(200);
    expect(fake.batchRemove).toHaveBeenCalledWith(gids);

    const move = await request(port, '/api/tasks/batch/move', {
      method: 'POST',
      headers: authHeaders,
      body: { gids, direction: 'top' },
    });
    expect(move.status).toBe(200);
    expect(fake.moveTasks).toHaveBeenCalledWith({ gids, direction: 'top' });

    const reAdd = await request(port, '/api/tasks/batch/re-add', {
      method: 'POST',
      headers: authHeaders,
      body: { gids, mode: 'redownload', overwrite: true },
    });
    expect(reAdd.status).toBe(200);
    expect(fake.reAddTasks).toHaveBeenCalledWith({
      gids,
      mode: 'redownload',
      overwrite: true,
    });

    const seed = await request(port, '/api/tasks/batch/stop-seeding', {
      method: 'POST',
      headers: authHeaders,
      body: { gids },
    });
    expect(seed.status).toBe(200);
    expect(fake.stopSeeding).toHaveBeenCalledWith(gids);

    const seedTarget = await request(port, '/api/tasks/batch/seed-target', {
      method: 'POST',
      headers: authHeaders,
      body: { gids, seedRatio: 2, seedTime: 30 },
    });
    expect(seedTarget.status).toBe(200);
    expect(fake.updateSeedTargets).toHaveBeenCalledWith({
      gids,
      patch: { seedRatio: 2, seedTime: 30 },
    });

    const singleSeedTarget = await request(
      port,
      `/api/tasks/${gids[0]}/seed-target`,
      {
        method: 'POST',
        headers: authHeaders,
        body: { seedRatio: 3, seedTime: 120 },
      },
    );
    expect(singleSeedTarget.status).toBe(200);
    expect(fake.updateSeedTarget).toHaveBeenCalledWith({
      gid: gids[0],
      patch: { seedRatio: 3, seedTime: 120 },
    });

    const files = await request(port, '/api/tasks/batch/delete-files', {
      method: 'POST',
      headers: authHeaders,
      body: { gids },
    });
    expect(files.status).toBe(200);
    expect(fake.deleteFiles).toHaveBeenCalledWith({
      gids,
      deleteFiles: true,
    });
  });

  it('批量接口拒绝非法 GID 与参数', async () => {
    await start();
    const empty = await request(port, '/api/tasks/batch/pause', {
      method: 'POST',
      headers: authHeaders,
      body: { gids: [] },
    });
    expect(empty.status).toBe(400);

    const invalidGid = await request(port, '/api/tasks/batch/pause', {
      method: 'POST',
      headers: authHeaders,
      body: { gids: ['not-a-gid'] },
    });
    expect(invalidGid.status).toBe(400);

    const invalidDirection = await request(port, '/api/tasks/batch/move', {
      method: 'POST',
      headers: authHeaders,
      body: { gids: ['1111111111111111'], direction: 'left' },
    });
    expect(invalidDirection.status).toBe(400);

    const invalidMode = await request(port, '/api/tasks/batch/re-add', {
      method: 'POST',
      headers: authHeaders,
      body: { gids: ['1111111111111111'], mode: 'unknown' },
    });
    expect(invalidMode.status).toBe(400);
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

  it('相同 Idempotency-Key 只创建一次任务', async () => {
    const fake = await start();
    const body = { uris: ['https://example.com/idempotent.zip'] };
    const first = await request(port, '/api/tasks', {
      method: 'POST',
      headers: { ...authHeaders, 'Idempotency-Key': 'create-1' },
      body,
    });
    const second = await request(port, '/api/tasks', {
      method: 'POST',
      headers: { ...authHeaders, 'Idempotency-Key': 'create-1' },
      body,
    });
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(second.body).toEqual(first.body);
    expect(fake.addTasks).toHaveBeenCalledTimes(1);

    const conflict = await request(port, '/api/tasks', {
      method: 'POST',
      headers: { ...authHeaders, 'Idempotency-Key': 'create-1' },
      body: { uris: ['https://example.com/other.zip'] },
    });
    expect(conflict.status).toBe(409);
    expect(
      (conflict.body?.error as { code?: string } | undefined)?.code,
    ).toBe('IDEMPOTENCY_CONFLICT');
  });
});
