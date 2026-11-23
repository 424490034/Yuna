/**
 * @jest-environment node
 */
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { OidcError } from '../auth/oidc/discovery';
import type { OidcProvider } from '../auth/oidc/provider';
import { createHeadlessAuthRuntime } from '../auth/runtime';
import { loadServerConfig } from '../config';
import { request, startHarness } from './helpers/serverHarness';

/** 创建 OIDC 提供方桩 */
const createProvider = (overrides: Partial<OidcProvider> = {}): OidcProvider => ({
  authorizationRequest: async () => ({ url: '', state: '', nonce: '' }),
  handleCallback: async () => {
    throw new Error('unused');
  },
  refresh: async ({ refreshToken }) => ({
    identity: {
      provider: 'oidc',
      subject: 'subject-1',
      username: 'alice',
      displayName: 'Alice',
      email: 'alice@example.com',
      groups: ['developers'],
    },
    idToken: 'id-2',
    refreshToken: refreshToken === 'refresh-1' ? 'refresh-2' : refreshToken,
    accessToken: 'access-2',
    accessTokenExpiresAt: Date.now() + 300000,
  }),
  revoke: async () => true,
  logoutUrl: async () => 'https://issuer.example/logout',
  discovery: async () => {
    throw new Error('unused');
  },
  ...overrides,
});

describe('认证刷新路由', () => {
  let tempDir = '';

  beforeEach(() => {
    tempDir = mkdtempSync(path.join(os.tmpdir(), 'yuna-auth-refresh-'));
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  it('刷新会话并轮换 Cookie，登出撤销远端令牌', async () => {
    const config = loadServerConfig({
      env: { YUNA_DATA_DIR: tempDir, YUNA_AUTH_TOKEN: 'secret-token' },
      cwd: tempDir,
    });
    const provider = createProvider();
    const refresh = jest.spyOn(provider, 'refresh');
    const revoke = jest.spyOn(provider, 'revoke');
    const runtime = createHeadlessAuthRuntime(config.auth, { oidc: provider });
    const issued = runtime.issueSession(
      {
        provider: 'oidc',
        subject: 'subject-1',
        username: 'alice',
        displayName: 'Alice',
        email: 'alice@example.com',
        groups: ['developers'],
      },
      { idToken: 'id-1', refreshToken: 'refresh-1' },
    );
    const harness = await startHarness(
      { authToken: 'secret-token', dataDir: tempDir },
      undefined,
      undefined,
      runtime,
    );
    try {
      const cookie = `${config.auth.cookie.name}=${issued.token}`;
      const response = await request(harness.port, '/api/auth/refresh', {
        method: 'POST',
        headers: { cookie },
      });
      expect(response.status).toBe(200);
      expect(refresh).toHaveBeenCalledWith({
        refreshToken: 'refresh-1',
        idToken: 'id-1',
      });
      expect(runtime.sessions.getByToken(issued.token)).toBeNull();
      const setCookie = response.headers['set-cookie'];
      const cookieHeader = Array.isArray(setCookie) ? setCookie[0] : setCookie;
      expect(cookieHeader).toContain(config.auth.cookie.name);
      const nextCookie = (cookieHeader || '').split(';')[0];

      const logout = await request(harness.port, '/api/auth/logout', {
        method: 'POST',
        headers: { cookie: nextCookie },
      });
      expect(logout.status).toBe(200);
      expect(revoke).toHaveBeenCalledWith('refresh-2');
    } finally {
      await new Promise<void>((resolve) =>
        harness.server.close(() => resolve()),
      );
    }
  });

  it('刷新失败撤销会话并清除 Cookie', async () => {
    const config = loadServerConfig({
      env: { YUNA_DATA_DIR: tempDir, YUNA_AUTH_TOKEN: 'secret-token' },
      cwd: tempDir,
    });
    const provider = createProvider({
      refresh: async () => {
        throw new OidcError('OIDC_REFRESH_INVALID', '刷新令牌无效');
      },
    });
    const runtime = createHeadlessAuthRuntime(config.auth, { oidc: provider });
    const issued = runtime.issueSession(
      {
        provider: 'oidc',
        subject: 'subject-1',
        username: 'alice',
        displayName: 'Alice',
        email: 'alice@example.com',
        groups: ['developers'],
      },
      { idToken: 'id-1', refreshToken: 'refresh-1' },
    );
    const harness = await startHarness(
      { authToken: 'secret-token', dataDir: tempDir },
      undefined,
      undefined,
      runtime,
    );
    try {
      const response = await request(harness.port, '/api/auth/refresh', {
        method: 'POST',
        headers: { cookie: `${config.auth.cookie.name}=${issued.token}` },
      });
      expect(response.status).toBe(401);
      expect((response.body as { error: { code: string } }).error.code).toBe(
        'OIDC_REFRESH_INVALID',
      );
      const setCookie = response.headers['set-cookie'];
      const cookieHeader = Array.isArray(setCookie) ? setCookie[0] : setCookie;
      expect(cookieHeader).toContain('Max-Age=0');
      expect(runtime.sessions.getByToken(issued.token)).toBeNull();
    } finally {
      await new Promise<void>((resolve) =>
        harness.server.close(() => resolve()),
      );
    }
  });

  it('能力接口明确标记 SCIM 不支持', async () => {
    const config = loadServerConfig({
      env: { YUNA_DATA_DIR: tempDir, YUNA_AUTH_TOKEN: 'secret-token' },
      cwd: tempDir,
    });
    const runtime = createHeadlessAuthRuntime(config.auth, {
      oidc: createProvider(),
    });
    const harness = await startHarness(
      { authToken: 'secret-token', dataDir: tempDir },
      undefined,
      undefined,
      runtime,
    );
    try {
      const capabilities = await request(
        harness.port,
        '/api/auth/capabilities',
      );
      expect(capabilities.status).toBe(200);
      expect(capabilities.body?.scim).toMatchObject({ supported: false });
      expect(capabilities.body?.directorySync).toMatchObject({
        supported: false,
      });
      const providers = await request(harness.port, '/api/auth/providers');
      expect(providers.body?.providers).toMatchObject({
        scim: false,
        directorySync: false,
      });
    } finally {
      await new Promise<void>((resolve) =>
        harness.server.close(() => resolve()),
      );
    }
  });

  it('非 OIDC 会话返回不支持刷新', async () => {
    const config = loadServerConfig({
      env: { YUNA_DATA_DIR: tempDir, YUNA_AUTH_TOKEN: 'secret-token' },
      cwd: tempDir,
    });
    const runtime = createHeadlessAuthRuntime(config.auth, {
      oidc: createProvider(),
    });
    const issued = runtime.issueSession({
      provider: 'ldap',
      subject: 'alice',
      username: 'alice',
      displayName: 'Alice',
      email: '',
      groups: [],
    });
    const harness = await startHarness(
      { authToken: 'secret-token', dataDir: tempDir },
      undefined,
      undefined,
      runtime,
    );
    try {
      const response = await request(harness.port, '/api/auth/refresh', {
        method: 'POST',
        headers: { cookie: `${config.auth.cookie.name}=${issued.token}` },
      });
      expect(response.status).toBe(400);
      expect((response.body as { error: { code: string } }).error.code).toBe(
        'REFRESH_UNSUPPORTED',
      );
    } finally {
      await new Promise<void>((resolve) =>
        harness.server.close(() => resolve()),
      );
    }
  });
});
