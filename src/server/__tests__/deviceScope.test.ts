/**
 * @jest-environment node
 */
import { mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { createApp } from '../app';
import { loadServerConfig } from '../config';
import { createHeadlessAuthRuntime } from '../auth/runtime';
import { createDeviceTokenStore } from '../auth/deviceTokenStore';
import { createPairingService } from '../auth/pairing';
import type { BridgeRuntime } from '../bridgeSecure';
import { createFakeCore, createFakeHistory, request } from './helpers/serverHarness';

/** 测试用临时目录 */
let tempDir = '';
/** 测试服务器 */
let server: http.Server | null = null;
/** 测试端口 */
let port = 0;
/** 设备令牌 */
let deviceToken = '';
/** 查看会话 Cookie 名 */
let cookieName = '';
/** 查看会话令牌 */
let viewerToken = '';

/** 伪造桥接运行时，仅供路由权限测试 */
const bridgeFake = {
  status: () => ({
    enabled: true,
    publicUrl: null,
    instanceId: 'test-instance',
    credentials: 0,
    pendingPairingCodes: 0,
    liveConnections: 0,
  }),
  createPairingCode: () => ({
    ok: true,
    code: 'ABCDEFGH',
    formattedCode: 'ABCD-EFGH',
    expiresAt: 0,
    ttlSeconds: 300,
  }),
  listCredentials: () => [],
  revokeCredential: async () => false,
  issueNonce: () => ({ ok: false, reason: 'test' }),
} as unknown as BridgeRuntime;

describe('设备令牌与管理面隔离', () => {
  beforeEach(async () => {
    tempDir = mkdtempSync(path.join(os.tmpdir(), 'yuna-device-scope-'));
    const config = loadServerConfig({
      env: {
        YUNA_DATA_DIR: tempDir,
        YUNA_AUTH_TOKEN: 'secret-token',
        YUNA_AUTH_DOWNLOADER_GROUPS: 'developers',
      },
      cwd: tempDir,
    });
    cookieName = config.auth.cookie.name;
    const runtime = createHeadlessAuthRuntime(config.auth);
    const viewer = runtime.issueSession({
      provider: 'ldap',
      subject: 'viewer',
      username: 'viewer',
      displayName: 'Viewer',
      email: '',
      groups: [],
    });
    viewerToken = viewer.token;
    const deviceTokens = createDeviceTokenStore(config.deviceTokensFile);
    deviceTokens.load();
    deviceToken = deviceTokens.issue({ name: 'remote-cli' }).token;
    const fake = createFakeCore();
    const history = createFakeHistory();
    const app = createApp({
      config,
      core: fake.core,
      history: history.history,
      headlessAuth: runtime,
      auth: {
        operatorToken: 'secret-token',
        deviceTokens,
        pairing: createPairingService({ store: deviceTokens }),
      },
      bridge: bridgeFake,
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

  it('设备令牌可创建并读取自己的下载任务', async () => {
    const created = await request(port, '/api/tasks', {
      method: 'POST',
      headers: { authorization: `Bearer ${deviceToken}` },
      body: { uris: ['https://example.com/file.zip'] },
    });
    expect(created.status).toBe(201);
    const listed = await request(port, '/api/tasks', {
      headers: { authorization: `Bearer ${deviceToken}` },
    });
    expect(listed.status).toBe(200);
  });

  it('设备令牌不能访问设置、插件、用户与配对审批', async () => {
    const headers = { authorization: `Bearer ${deviceToken}` };
    const cases: Array<{ method: string; path: string; body?: unknown }> = [
      { method: 'PUT', path: '/api/settings', body: { proxyUrl: '' } },
      { method: 'POST', path: '/api/plugins/install', body: { sourcePath: '/tmp/plugin' } },
      { method: 'GET', path: '/api/users' },
      { method: 'POST', path: '/api/auth/pair/approve', body: { requestId: 'x' } },
      { method: 'GET', path: '/api/audit' },
    ];
    for (const item of cases) {
      const response = await request(port, item.path, {
        method: item.method,
        headers,
        body: item.body,
      });
      expect([401, 403]).toContain(response.status);
    }
  });

  it('查看会话不能生成桥接配对码', async () => {
    const denied = await request(port, '/api/bridge/pairing/code', {
      method: 'POST',
      headers: { cookie: `${cookieName}=${viewerToken}` },
    });
    expect(denied.status).toBe(403);
    const allowed = await request(port, '/api/bridge/pairing/code', {
      method: 'POST',
      headers: { authorization: 'Bearer secret-token' },
    });
    expect(allowed.status).toBe(201);
  });
});
