/**
 * @jest-environment node
 */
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
});
