/**
 * @jest-environment node
 */
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { DownloadBridgeServer } from '../bridgeServer';
import { PairingService } from '../pairingService';
import { TrustedClientStore } from '../tokenStore';
import type { DownloadSubmitter } from '../downloadSubmit';

/** 扩展 ID */
const EXT_ID = 'a'.repeat(32);
/** 扩展来源 */
const ORIGIN = `chrome-extension://${EXT_ID}`;

/** 临时目录 */
let tempDir = '';
/** 桥服务 */
let server: DownloadBridgeServer | null = null;
/** 提交桩 */
const submitMock = jest.fn();

/** Local task controller mock */
const tasksMock = {
  list: jest.fn(),
  pause: jest.fn(),
  resume: jest.fn(),
  remove: jest.fn(),
};

/** 创建测试桥 */
const createServer = async (
  trustedExtensionIds?: string[],
): Promise<DownloadBridgeServer> => {
  tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'download-bridge-http-'));
  const store = new TrustedClientStore({
    filePath: path.join(tempDir, 'clients.json'),
  });
  const pairing = new PairingService({ store, trustedExtensionIds });
  const submitter: DownloadSubmitter = {
    submit: submitMock,
  };
  const bridge = new DownloadBridgeServer({
    store,
    pairing,
    submitter,
    tasks: tasksMock,
    ports: [],
  });
  await bridge.start();
  return bridge;
};

/** 发起 HTTP 请求 */
const request = (
  port: number,
  route: string,
  options: {
    method?: string;
    body?: unknown;
    headers?: Record<string, string>;
  } = {},
): Promise<{ status: number; body: Record<string, unknown> | null }> =>
  new Promise((resolve, reject) => {
    const payload = options.body === undefined ? undefined : JSON.stringify(options.body);
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: route,
        method: options.method ?? 'POST',
        headers: {
          'content-type': 'application/json',
          ...(payload ? { 'content-length': Buffer.byteLength(payload) } : {}),
          ...(options.headers ?? {}),
        },
      },
      (res) => {
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', (chunk: string) => {
          raw += chunk;
        });
        res.on('end', () => {
          resolve({
            status: res.statusCode ?? 0,
            body: raw ? (JSON.parse(raw) as Record<string, unknown>) : null,
          });
        });
      },
    );
    req.on('error', reject);
    if (payload) {
      req.write(payload);
    }
    req.end();
  });

describe('DownloadBridgeServer', () => {
  beforeEach(() => {
    submitMock.mockReset();
    submitMock.mockResolvedValue({ taskId: 'gid-1', duplicate: false });
    tasksMock.list.mockReset();
    tasksMock.pause.mockReset();
    tasksMock.resume.mockReset();
    tasksMock.remove.mockReset();
    tasksMock.list.mockResolvedValue({ tasks: [] });
    tasksMock.pause.mockResolvedValue(undefined);
    tasksMock.resume.mockResolvedValue(undefined);
    tasksMock.remove.mockResolvedValue(undefined);
  });

  afterEach(async () => {
    await server?.stop();
    server = null;
    if (tempDir) {
      await fs.rm(tempDir, { recursive: true, force: true });
      tempDir = '';
    }
  });

  it('健康检查无需令牌且校验 Host', async () => {
    server = await createServer();
    const port = server.getHealth().port;
    expect(port).toBeTruthy();
    const health = await request(port as number, '/health', { method: 'GET' });
    expect(health.status).toBe(200);
    expect(health.body?.app).toBe('yuna-download-bridge');
    const rejected = await request(port as number, '/health', {
      method: 'GET',
      headers: { host: 'evil.example' },
    });
    expect(rejected.status).toBe(403);
  });

  it('完成配对、令牌下发、下载提交与撤销', async () => {
    server = await createServer();
    const port = server.getHealth().port as number;
    const pair = server.startPairing();

    const start = await request(port, '/pair/start', {
      body: {
        code: pair.code,
        browser: 'chromium',
        extensionId: EXT_ID,
        installationId: 'install-0001',
      },
      headers: { origin: ORIGIN },
    });
    expect(start.status).toBe(200);
    const awaiting = await server.getPairStatus(pair.pairId);
    expect(awaiting?.status).toBe('awaiting-confirmation');
    await server.decidePair(pair.pairId, true);

    const poll = await request(port, '/pair/status', {
      body: {
        pairId: pair.pairId,
        browser: 'chromium',
        extensionId: EXT_ID,
        installationId: 'install-0001',
      },
      headers: { origin: ORIGIN },
    });
    expect(poll.status).toBe(200);
    const token = poll.body?.token as string;
    expect(token).toBeTruthy();

    const wrongOrigin = await request(port, '/download/submit', {
      body: { url: 'https://downloads.example.com/a.bin' },
      headers: {
        origin: `chrome-extension://${'b'.repeat(32)}`,
        authorization: `Bearer ${token}`,
      },
    });
    expect(wrongOrigin.status).toBe(403);

    const submit = await request(port, '/download/submit', {
      body: {
        url: 'https://downloads.example.com/a.bin',
        submitId: 'submit-1',
      },
      headers: { origin: ORIGIN, authorization: `Bearer ${token}` },
    });
    expect(submit.status).toBe(200);
    expect(submit.body?.taskId).toBe('gid-1');
    expect(submitMock).toHaveBeenCalledTimes(1);

    const duplicate = await request(port, '/download/submit', {
      body: {
        url: 'https://downloads.example.com/a.bin',
        submitId: 'submit-1',
      },
      headers: { origin: ORIGIN, authorization: `Bearer ${token}` },
    });
    expect(duplicate.body?.duplicate).toBe(true);
    expect(submitMock).toHaveBeenCalledTimes(1);

    const taskHeaders = {
      origin: ORIGIN,
      authorization: `Bearer ${token}`,
    };
    const taskList = await request(port, '/tasks/list', {
      body: { status: 'all' },
      headers: taskHeaders,
    });
    expect(taskList.status).toBe(200);
    expect(tasksMock.list).toHaveBeenCalledWith('all');

    const pause = await request(port, '/tasks/pause', {
      body: { taskId: 'a'.repeat(16) },
      headers: taskHeaders,
    });
    expect(pause.status).toBe(200);
    expect(tasksMock.pause).toHaveBeenCalledWith('a'.repeat(16));

    const resume = await request(port, '/tasks/resume', {
      body: { taskId: 'b'.repeat(16) },
      headers: taskHeaders,
    });
    expect(resume.status).toBe(200);
    expect(tasksMock.resume).toHaveBeenCalledWith('b'.repeat(16));

    const remove = await request(port, '/tasks/remove', {
      body: { taskId: 'c'.repeat(16) },
      headers: taskHeaders,
    });
    expect(remove.status).toBe(200);
    expect(tasksMock.remove).toHaveBeenCalledWith('c'.repeat(16));

    const clients = server.listClients();
    expect(clients.clients).toHaveLength(1);
    await server.revokeClient(clients.clients[0].id);

    const revoked = await request(port, '/download/submit', {
      body: { url: 'https://downloads.example.com/a.bin' },
      headers: { origin: ORIGIN, authorization: `Bearer ${token}` },
    });
    expect(revoked.status).toBe(401);
  });

  it('拒绝缺失令牌、来源不一致与查询串令牌', async () => {
    server = await createServer();
    const port = server.getHealth().port as number;
    const missing = await request(port, '/download/submit', {
      body: { url: 'https://downloads.example.com/a.bin' },
      headers: { origin: ORIGIN },
    });
    expect(missing.status).toBe(401);

    const missingTasks = await request(port, '/tasks/list', {
      body: {},
      headers: { origin: ORIGIN },
    });
    expect(missingTasks.status).toBe(401);

    const queryToken = await request(port, '/download/submit?token=abc', {
      body: { url: 'https://downloads.example.com/a.bin' },
      headers: {
        origin: ORIGIN,
        authorization: 'Bearer token-value-1234567890123456789012345',
      },
    });
    expect(queryToken.status).toBe(400);
  });

  it('拒绝未知扩展与旧客户端缺失身份', async () => {
    server = await createServer([EXT_ID]);
    const port = server.getHealth().port as number;
    const pair = server.startPairing();
    const unknown = await request(port, '/pair/start', {
      body: {
        code: pair.code,
        browser: 'chromium',
        extensionId: 'b'.repeat(32),
        installationId: 'install-0001',
      },
      headers: { origin: `chrome-extension://${'b'.repeat(32)}` },
    });
    expect(unknown.status).toBe(403);
    expect((unknown.body?.error as { code?: string }).code).toBe(
      'EXTENSION_REJECTED',
    );

    const legacy = await request(port, '/pair/start', {
      body: { code: pair.code, browser: 'chromium' },
      headers: { origin: ORIGIN },
    });
    expect(legacy.status).toBe(403);

    const missingOrigin = await request(port, '/pair/start', {
      body: {
        code: pair.code,
        browser: 'chromium',
        extensionId: EXT_ID,
        installationId: 'install-0001',
      },
    });
    expect(missingOrigin.status).toBe(403);
  });

  it('待批准请求展示来源与客户端信息', async () => {
    const firefoxOriginId = '123e4567-e89b-42d3-a456-426614174000';
    server = await createServer([EXT_ID, firefoxOriginId]);
    const port = server.getHealth().port as number;
    const pair = server.startPairing();
    const start = await request(port, '/pair/start', {
      body: {
        code: pair.code,
        browser: 'firefox',
        extensionId: firefoxOriginId,
        installationId: 'install-0001',
      },
      headers: {
        origin: `moz-extension://${firefoxOriginId}`,
        'user-agent': 'Firefox/121',
      },
    });
    expect(start.status).toBe(200);
    const status = await server.getPairStatus(pair.pairId);
    expect(status?.request?.origin).toBe(
      `moz-extension://${firefoxOriginId}`,
    );
    expect(status?.request?.client?.userAgent).toBe('Firefox/121');
  });
});
