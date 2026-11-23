/**
 * @jest-environment node
 */
import type http from 'node:http';
import { HttpError } from '../core/errors';
import {
  authHeaders,
  request,
  startHarness,
} from './helpers/serverHarness';

/** 当前测试服务 */
let server: http.Server | null = null;
/** 当前测试端口 */
let port = 0;

describe('API 错误与分页契约', () => {
  afterEach(async () => {
    if (server) {
      await new Promise<void>((resolve) => server?.close(() => resolve()));
      server = null;
    }
  });

  /**
   * 启动测试服务并记录实例
   * @returns 测试句柄
   */
  const start = async () => {
    const harness = await startHarness();
    server = harness.server;
    port = harness.port;
    return harness;
  };

  it('分页参数不合法时返回 400 INVALID_QUERY', async () => {
    await start();
    const response = await request(port, '/api/tasks?offset=0&limit=0', {
      headers: authHeaders,
    });
    expect(response.status).toBe(400);
    expect(
      (response.body?.error as { code?: string } | undefined)?.code,
    ).toBe('INVALID_QUERY');
  });

  it('幂等键超长时返回 400 INVALID_IDEMPOTENCY_KEY', async () => {
    await start();
    const response = await request(port, '/api/tasks', {
      method: 'POST',
      headers: { ...authHeaders, 'Idempotency-Key': 'x'.repeat(129) },
      body: { uris: ['https://example.com/too-long-key.zip'] },
    });
    expect(response.status).toBe(400);
    expect(
      (response.body?.error as { code?: string } | undefined)?.code,
    ).toBe('INVALID_IDEMPOTENCY_KEY');
  });

  it('未知业务错误码原样返回且保持统一结构', async () => {
    const fake = await start();
    fake.listTasks.mockRejectedValueOnce(
      new HttpError(422, 'FUTURE_TASK_RULE', '未来规则未实现'),
    );
    const response = await request(port, '/api/tasks', {
      headers: authHeaders,
    });
    expect(response.status).toBe(422);
    expect(response.body).toEqual({
      error: { code: 'FUTURE_TASK_RULE', message: '未来规则未实现' },
    });
  });

  it('未预期异常统一映射为 500 INTERNAL_ERROR 且不泄露内部信息', async () => {
    const fake = await start();
    fake.listTasks.mockRejectedValueOnce(
      new Error('secret-internal-detail'),
    );
    const response = await request(port, '/api/tasks', {
      headers: authHeaders,
    });
    expect(response.status).toBe(500);
    expect(response.body).toEqual({
      error: { code: 'INTERNAL_ERROR', message: '服务器内部错误' },
    });
    expect(JSON.stringify(response.body)).not.toContain('secret-internal-detail');
  });
});
