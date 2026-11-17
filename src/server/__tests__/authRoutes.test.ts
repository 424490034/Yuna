/**
 * @jest-environment node
 */
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDeviceTokenStore } from '../auth/deviceTokenStore';
import { createPairingService } from '../auth/pairing';
import { createHeadlessAuthRuntime } from '../auth/runtime';
import { loadServerConfig } from '../config';
import { request, startHarness } from './helpers/serverHarness';

/** 认证头 */
const AUTH = { authorization: 'Bearer secret-token' };

describe('auth routes', () => {
  let tempDir = '';
  let store: ReturnType<typeof createDeviceTokenStore>;
  let pairing: ReturnType<typeof createPairingService>;

  beforeEach(() => {
    tempDir = mkdtempSync(path.join(os.tmpdir(), 'yuna-auth-routes-'));
    store = createDeviceTokenStore(path.join(tempDir, 'tokens.json'));
    store.load();
    pairing = createPairingService({ store });
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  it('设备码申请、审批与令牌领取', async () => {
    const harness = await startHarness({}, {
      operatorToken: 'secret-token',
      deviceTokens: store,
      pairing,
    });
    try {
      const start = await request(harness.port, '/api/auth/pair/request', {
        method: 'POST',
        body: { clientName: 'remote-cli' },
      });
      expect(start.status).toBe(201);
      const startBody = start.body as { requestId: string; userCode: string };
      expect(startBody.userCode).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);

      const approve = await request(harness.port, '/api/auth/pair/approve', {
        method: 'POST',
        headers: AUTH,
        body: { requestId: startBody.requestId, approve: true },
      });
      expect(approve.status).toBe(200);

      const poll = await request(harness.port, '/api/auth/pair/poll', {
        method: 'POST',
        body: { requestId: startBody.requestId },
      });
      expect(poll.status).toBe(200);
      const pollBody = poll.body as { status: string; token: string };
      expect(pollBody.status).toBe('approved');
      expect(store.verify(pollBody.token)).toBe(true);

      const devices = await request(harness.port, '/api/auth/devices', {
        headers: AUTH,
      });
      expect(devices.status).toBe(200);
      const list = devices.body?.devices as Array<{ id: string }>;
      expect(list).toHaveLength(1);

      const revoke = await request(
        harness.port,
        `/api/auth/devices/${list[0].id}`,
        { method: 'DELETE', headers: AUTH },
      );
      expect(revoke.status).toBe(200);
      expect(store.verify(pollBody.token)).toBe(false);
    } finally {
      await new Promise<void>((resolve) => harness.server.close(() => resolve()));
    }
  });

  it('操作员令牌换取 HttpOnly 会话并支持退出', async () => {
    const config = loadServerConfig({
      env: { YUNA_DATA_DIR: tempDir, YUNA_AUTH_TOKEN: 'secret-token' },
      cwd: tempDir,
    });
    const runtime = createHeadlessAuthRuntime(config.auth);
    const harness = await startHarness(
      { authToken: 'secret-token', dataDir: tempDir },
      undefined,
      undefined,
      runtime,
    );
    try {
      const login = await request(harness.port, '/api/auth/operator/login', {
        method: 'POST',
        body: { token: 'secret-token' },
      });
      expect(login.status).toBe(200);
      const setCookie = login.headers['set-cookie'];
      const cookieHeader = Array.isArray(setCookie) ? setCookie[0] : setCookie;
      expect(cookieHeader).toContain('HttpOnly');
      const cookie = (cookieHeader || '').split(';')[0];

      const session = await request(harness.port, '/api/auth/session', {
        headers: { cookie },
      });
      expect(session.status).toBe(200);
      const principal = session.body?.principal as { roles: string[] };
      expect(principal.roles).toContain('operator');

      const crossSite = await request(harness.port, '/api/auth/logout', {
        method: 'POST',
        headers: { cookie, origin: 'https://evil.example' },
      });
      expect(crossSite.status).toBe(403);

      const logout = await request(harness.port, '/api/auth/logout', {
        method: 'POST',
        headers: { cookie },
      });
      expect(logout.status).toBe(200);
      const after = await request(harness.port, '/api/auth/session', {
        headers: { cookie },
      });
      expect(after.status).toBe(401);
    } finally {
      await new Promise<void>((resolve) => harness.server.close(() => resolve()));
    }
  });

  it('未认证不能审批配对', async () => {
    const harness = await startHarness({}, {
      operatorToken: 'secret-token',
      deviceTokens: store,
      pairing,
    });
    try {
      const start = await request(harness.port, '/api/auth/pair/request', {
        method: 'POST',
        body: { clientName: 'remote-cli' },
      });
      const requestId = (start.body as { requestId: string }).requestId;
      const approve = await request(harness.port, '/api/auth/pair/approve', {
        method: 'POST',
        body: { requestId, approve: true },
      });
      expect(approve.status).toBe(401);
      expect(pairing.listPending()).toHaveLength(1);
    } finally {
      await new Promise<void>((resolve) => harness.server.close(() => resolve()));
    }
  });
});
