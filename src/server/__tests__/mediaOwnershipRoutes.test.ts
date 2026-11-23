/**
 * @jest-environment node
 */
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import express from 'express';
import { errorHandler } from '../middleware/errorHandler';
import { createMediaRouter } from '../routes/media';
import {
  OPERATOR_PRINCIPAL_ID,
  type Principal,
} from '../auth/principal';
import type { Role } from '../auth/roles';
import { createMediaHarness } from './helpers/mediaHarness';

/**
 * 创建测试身份
 * @param id 身份标识
 * @param roles 角色列表
 * @returns 身份
 */
const createPrincipal = (id: string, roles: Role[]): Principal => ({
  id,
  kind: 'user',
  username: id,
  displayName: id,
  tenantId: 'default',
  roles,
  source: 'session',
  provider: 'oidc',
});

/** 路由测试身份 */
const principals: Record<string, Principal> = {
  alice: createPrincipal('user:alice', ['downloader']),
  bob: createPrincipal('user:bob', ['downloader']),
  operator: createPrincipal(OPERATOR_PRINCIPAL_ID, ['operator']),
};

/**
 * 发起 JSON 请求
 * @param port 端口
 * @param route 路由
 * @param principalKey 测试身份键
 * @param method 方法
 * @param body 请求体
 * @returns 响应
 */
const requestJson = (
  port: number,
  route: string,
  principalKey: string,
  method = 'GET',
  body?: unknown,
): Promise<{ status: number; body: Record<string, unknown> | null }> =>
  new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: route,
        method,
        headers: {
          'x-test-principal': principalKey,
          ...(payload
            ? {
                'content-type': 'application/json',
                'content-length': Buffer.byteLength(payload),
              }
            : {}),
        },
      },
      (res) => {
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', (chunk: string) => {
          raw += chunk;
        });
        res.on('end', () => {
          let parsed: Record<string, unknown> | null = null;
          if (raw) {
            try {
              parsed = JSON.parse(raw) as Record<string, unknown>;
            } catch {
              parsed = null;
            }
          }
          resolve({ status: res.statusCode ?? 0, body: parsed });
        });
      },
    );
    req.on('error', reject);
    if (payload !== undefined) {
      req.write(payload);
    }
    req.end();
  });

describe('Headless 媒体路由归属隔离', () => {
  let root = '';
  let server: http.Server | null = null;
  let port = 0;
  let service: ReturnType<typeof createMediaHarness>['service'] | null = null;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'yuna-media-owner-routes-'));
    const harness = createMediaHarness(root);
    service = harness.service;
    const app = express();
    app.use(express.json());
    app.use((req, res, next) => {
      const key = req.header('x-test-principal') ?? '';
      const principal = principals[key];
      if (principal) {
        res.locals.principal = principal;
      }
      next();
    });
    app.use('/api', createMediaRouter({ service: harness.service }));
    app.use(errorHandler);
    server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server?.listen(0, '127.0.0.1', () => resolve());
    });
    port = (server.address() as AddressInfo).port;
  });

  afterEach(async () => {
    service?.dispose();
    await new Promise<void>((resolve) => server?.close(() => resolve()));
    await rm(root, { recursive: true, force: true });
  });

  it('跨用户列表、读取与控制不可见', async () => {
    const aliceCreate = await requestJson(port, '/api/media', 'alice', 'POST', {
      url: 'https://cdn.example.com/alice.m3u8',
      dir: root,
    });
    const bobCreate = await requestJson(port, '/api/media', 'bob', 'POST', {
      url: 'https://cdn.example.com/bob.m3u8',
      dir: root,
    });
    expect(aliceCreate.status).toBe(202);
    expect(bobCreate.status).toBe(202);
    const aliceId = (aliceCreate.body?.task as { id: string }).id;
    const bobId = (bobCreate.body?.task as { id: string }).id;

    const aliceList = await requestJson(port, '/api/media', 'alice');
    expect(aliceList.status).toBe(200);
    expect(aliceList.body?.total).toBe(1);
    const aliceTasks = aliceList.body?.tasks as Array<{ id: string }>;
    expect(aliceTasks.map((task) => task.id)).toEqual([aliceId]);

    const bobList = await requestJson(port, '/api/media', 'bob');
    expect(bobList.body?.total).toBe(1);
    expect((bobList.body?.tasks as Array<{ id: string }>)[0]?.id).toBe(bobId);

    const operatorList = await requestJson(port, '/api/media', 'operator');
    expect(operatorList.body?.total).toBe(2);

    const denied = await requestJson(port, `/api/media/${bobId}`, 'alice');
    expect(denied.status).toBe(404);
    expect(
      (denied.body?.error as { code?: string } | undefined)?.code,
    ).toBe('MEDIA_TASK_NOT_FOUND');

    const actions = ['pause', 'resume', 'cancel', 'retry'];
    for (const action of actions) {
      const response = await requestJson(
        port,
        `/api/media/${bobId}/${action}`,
        'alice',
        'POST',
      );
      expect(response.status).toBe(404);
      expect(
        (response.body?.error as { code?: string } | undefined)?.code,
      ).toBe('MEDIA_TASK_NOT_FOUND');
    }

    await service?.waitForCompletion(aliceId);
    await service?.waitForCompletion(bobId);
  });

  it('清理仅移除当前主体已结束任务，操作员保留全量访问', async () => {
    const aliceCreate = await requestJson(port, '/api/media', 'alice', 'POST', {
      url: 'https://cdn.example.com/alice.m3u8',
      dir: root,
    });
    const bobCreate = await requestJson(port, '/api/media', 'bob', 'POST', {
      url: 'https://cdn.example.com/bob.m3u8',
      dir: root,
    });
    const aliceId = (aliceCreate.body?.task as { id: string }).id;
    const bobId = (bobCreate.body?.task as { id: string }).id;
    await service?.waitForCompletion(aliceId);
    await service?.waitForCompletion(bobId);

    const cleaned = await requestJson(port, '/api/media/clean', 'alice', 'POST');
    expect(cleaned.status).toBe(200);
    expect(cleaned.body?.removed).toBe(1);

    const aliceDetail = await requestJson(
      port,
      `/api/media/${aliceId}`,
      'alice',
    );
    expect(aliceDetail.status).toBe(404);
    const bobDetail = await requestJson(port, `/api/media/${bobId}`, 'bob');
    expect(bobDetail.status).toBe(200);

    const operatorList = await requestJson(port, '/api/media', 'operator');
    expect(operatorList.body?.total).toBe(1);
    const operatorClean = await requestJson(
      port,
      '/api/media/clean',
      'operator',
      'POST',
    );
    expect(operatorClean.body?.removed).toBe(1);
  });
});
