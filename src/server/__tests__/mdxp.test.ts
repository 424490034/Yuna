/**
 * @jest-environment node
 */
import { HttpError } from '../core/errors';
import { MDXP_METHODS, MDXP_PROTOCOL_VERSION } from '../mdxp/constants';
import { request, startHarness, task } from './helpers/serverHarness';

/** 认证头 */
const AUTH = { authorization: 'Bearer secret-token' };

/**
 * 发送 JSON-RPC 请求
 * @param port 端口
 * @param method 方法
 * @param params 参数
 * @returns 响应
 */
const rpc = async (port: number, method: string, params: unknown = {}) =>
  request(port, '/mdxp', {
    method: 'POST',
    headers: AUTH,
    body: { jsonrpc: '2.0', id: 1, method, params },
  });

describe('mdxp router', () => {
  it('初始化方法名固定为 yuna/initialize 且不提供外部别名', async () => {
    expect(MDXP_METHODS.initialize).toBe('yuna/initialize');
    const harness = await startHarness();
    try {
      const response = await rpc(harness.port, 'yuna/initialize', {
        protocolVersion: MDXP_PROTOCOL_VERSION,
      });
      expect(response.status).toBe(200);
      const result = response.body?.result as {
        protocolVersion: string;
        server: { name: string };
      };
      expect(result.protocolVersion).toBe(MDXP_PROTOCOL_VERSION);
      expect(result.server.name).toBe('yuna-download');

      const alias = await rpc(harness.port, 'external/initialize');
      expect(alias.status).toBe(404);
      expect((alias.body?.error as { code: number }).code).toBe(-32601);
    } finally {
      await new Promise<void>((resolve) => harness.server.close(() => resolve()));
    }
  });

  it('返回任务列表与统计', async () => {
    const harness = await startHarness();
    try {
      const list = await rpc(harness.port, 'task/list', { status: 'downloading' });
      expect(list.status).toBe(200);
      const result = list.body?.result as { tasks: Array<{ id: string }> };
      expect(result.tasks[0]?.id).toBe(task.gid);

      const stats = await rpc(harness.port, 'stats/get');
      expect(stats.status).toBe(200);
      expect((stats.body?.result as { downloadSpeed: number }).downloadSpeed).toBe(1024);
    } finally {
      await new Promise<void>((resolve) => harness.server.close(() => resolve()));
    }
  });

  it('添加任务并返回首个任务', async () => {
    const harness = await startHarness();
    try {
      const response = await rpc(harness.port, 'download/add', {
        kind: 'url',
        uri: 'https://example.com/file.zip',
        saveDir: '/downloads',
        headers: { Accept: 'application/zip' },
        cookies: [{ name: 'sid', value: 'abc' }],
        referrer: 'https://example.com/page',
        userAgent: 'Agent/1.0',
      });
      expect(response.status).toBe(200);
      expect(harness.addTasks).toHaveBeenCalledWith(
        expect.objectContaining({
          uris: ['https://example.com/file.zip'],
          headers: { Accept: 'application/zip' },
          cookies: [{ name: 'sid', value: 'abc' }],
          referrer: 'https://example.com/page',
          userAgent: 'Agent/1.0',
        }),
      );
      const result = response.body?.result as { gids: string[] };
      expect(result.gids).toEqual([task.gid]);
    } finally {
      await new Promise<void>((resolve) => harness.server.close(() => resolve()));
    }
  });

  it('远程提交 torrent 并返回 infoHash', async () => {
    const harness = await startHarness();
    try {
      const response = await rpc(harness.port, 'download/add', {
        kind: 'torrent',
        torrent: 'ZGVtbw==',
        saveDir: '/downloads',
      });
      expect(response.status).toBe(200);
      expect(harness.addTorrentTasks).toHaveBeenCalledWith({
        torrent: 'ZGVtbw==',
        dir: '/downloads',
      });
      const result = response.body?.result as {
        gids: string[];
        infoHash: string;
        reused: boolean;
      };
      expect(result.gids).toEqual([task.gid]);
      expect(result.infoHash).toBe('a'.repeat(40));
      expect(result.reused).toBe(false);
    } finally {
      await new Promise<void>((resolve) => harness.server.close(() => resolve()));
    }
  });

  it('未知方法返回 JSON-RPC 错误', async () => {
    const harness = await startHarness();
    try {
      const response = await rpc(harness.port, 'task/unknown');
      expect(response.status).toBe(404);
      const error = response.body?.error as { code: number };
      expect(error.code).toBe(-32601);
    } finally {
      await new Promise<void>((resolve) => harness.server.close(() => resolve()));
    }
  });

  it('缺少令牌返回 401', async () => {
    const harness = await startHarness();
    try {
      const response = await request(harness.port, '/mdxp', {
        method: 'POST',
        body: { jsonrpc: '2.0', id: 1, method: 'task/list', params: {} },
      });
      expect(response.status).toBe(401);
    } finally {
      await new Promise<void>((resolve) => harness.server.close(() => resolve()));
    }
  });

  it('task/list 返回过滤后分页前总数', async () => {
    const harness = await startHarness();
    harness.listTasks.mockResolvedValue([task]);
    harness.getStats.mockResolvedValue({
      downloadSpeed: 1,
      uploadSpeed: 0,
      numActive: 7,
      numWaiting: 2,
      numStopped: 5,
      numStoppedTotal: 20,
    });
    try {
      const first = await rpc(harness.port, 'task/list', {
        status: 'downloading',
        offset: 0,
        limit: 1,
      });
      expect(first.status).toBe(200);
      const result = first.body?.result as {
        tasks: unknown[];
        total: number;
        query: Record<string, unknown>;
      };
      expect(result.tasks).toHaveLength(1);
      expect(result.total).toBe(7);
      expect(result.query).toEqual({ status: 'active', offset: 0, limit: 1 });

      const second = await rpc(harness.port, 'task/list', {
        status: 'downloading',
        offset: 5,
        limit: 2,
      });
      expect((second.body?.result as { total: number }).total).toBe(7);
      expect(harness.listTasks).toHaveBeenLastCalledWith({
        status: 'active',
        offset: 5,
        limit: 2,
      });

      const all = await rpc(harness.port, 'task/list', { status: 'all' });
      expect((all.body?.result as { total: number }).total).toBe(14);
    } finally {
      await new Promise<void>((resolve) => harness.server.close(() => resolve()));
    }
  });

  it('task/get 任务不存在时返回 null', async () => {
    const harness = await startHarness();
    harness.getTask.mockRejectedValueOnce(
      new HttpError(404, 'TASK_NOT_FOUND', '任务不存在'),
    );
    try {
      const response = await rpc(harness.port, 'task/get', { taskId: 'missing' });
      expect(response.status).toBe(200);
      expect((response.body?.result as { task: unknown }).task).toBeNull();
    } finally {
      await new Promise<void>((resolve) => harness.server.close(() => resolve()));
    }
  });

  it('stats/get 返回标准字段并保留旧字段', async () => {
    const harness = await startHarness();
    try {
      const response = await rpc(harness.port, 'stats/get');
      expect(response.status).toBe(200);
      expect(response.body?.result).toMatchObject({
        downloadSpeed: 1024,
        uploadSpeed: 32,
        numActive: 2,
        numWaiting: 3,
        numStopped: 4,
        numStoppedTotal: 5,
        totalDownloadSpeed: 1024,
        totalUploadSpeed: 32,
        activeTasks: 2,
        waitingTasks: 3,
        stoppedTasks: 4,
      });
    } finally {
      await new Promise<void>((resolve) => harness.server.close(() => resolve()));
    }
  });

  it('engine/status 返回标准状态与能力报告', async () => {
    const harness = await startHarness();
    harness.engineInfo.mockResolvedValue({
      reachable: true,
      version: '1.37.0',
      error: '',
    });
    try {
      const response = await rpc(harness.port, 'engine/status');
      expect(response.status).toBe(200);
      const result = response.body?.result as {
        state: string;
        version: string;
        error: unknown;
        featureReport: Record<string, boolean>;
      };
      expect(result.state).toBe('ready');
      expect(result.version).toBe('1.37.0');
      expect(result.error).toBeNull();
      expect(result.featureReport.taskList).toBe(true);
      expect(result.featureReport.removeFiles).toBe(false);
    } finally {
      await new Promise<void>((resolve) => harness.server.close(() => resolve()));
    }
  });

  it('task/remove 接受 deleteFiles 并显式返回未删除文件', async () => {
    const harness = await startHarness();
    try {
      const response = await rpc(harness.port, 'task/remove', {
        taskId: task.gid,
        deleteFiles: true,
      });
      expect(response.status).toBe(200);
      expect(response.body?.result).toEqual({
        ok: true,
        deletedFiles: false,
        deleteFilesSupported: false,
        deleteFilesRequested: true,
      });
      expect(harness.cancelTask).toHaveBeenCalledWith(task.gid);
    } finally {
      await new Promise<void>((resolve) => harness.server.close(() => resolve()));
    }
  });

  it('TASK_NOT_FOUND 映射为 ResourceUnavailable', async () => {
    const harness = await startHarness();
    harness.pauseTask.mockRejectedValueOnce(
      new HttpError(404, 'TASK_NOT_FOUND', '任务不存在'),
    );
    try {
      const response = await rpc(harness.port, 'task/pause', { taskId: 'missing' });
      expect(response.status).toBe(404);
      expect((response.body?.error as { code: number }).code).toBe(-32002);
    } finally {
      await new Promise<void>((resolve) => harness.server.close(() => resolve()));
    }
  });

  it('task/cancel 取消活动任务并回执', async () => {
    const harness = await startHarness();
    try {
      const response = await rpc(harness.port, 'task/cancel', { taskId: task.gid });
      expect(response.status).toBe(200);
      expect(response.body?.result).toMatchObject({
        ok: true,
        taskId: task.gid,
        cancelled: true,
      });
      expect(harness.cancelTask).toHaveBeenCalledWith(task.gid);
      // info 能力声明与实现一致（取消可回执）
      const init = await rpc(harness.port, 'yuna/initialize', {});
      expect(
        (init.body?.result as { capabilities: Record<string, boolean> })
          .capabilities.taskCancel,
      ).toBe(true);
    } finally {
      await new Promise<void>((resolve) => harness.server.close(() => resolve()));
    }
  });

  it('task/cancel 对缺失任务返回 ResourceUnavailable', async () => {
    const harness = await startHarness();
    harness.getTask.mockRejectedValueOnce(
      new HttpError(404, 'TASK_NOT_FOUND', '任务不存在'),
    );
    try {
      const response = await rpc(harness.port, 'task/cancel', { taskId: 'missing' });
      expect(response.status).toBe(404);
      expect((response.body?.error as { code: number }).code).toBe(-32002);
      expect(harness.cancelTask).not.toHaveBeenCalled();
    } finally {
      await new Promise<void>((resolve) => harness.server.close(() => resolve()));
    }
  });

  it('参数校验错误仍返回 InvalidParams', async () => {
    const harness = await startHarness();
    try {
      const response = await rpc(harness.port, 'task/get', { taskId: 123 });
      expect(response.status).toBe(400);
      expect((response.body?.error as { code: number }).code).toBe(-32602);
    } finally {
      await new Promise<void>((resolve) => harness.server.close(() => resolve()));
    }
  });
});
