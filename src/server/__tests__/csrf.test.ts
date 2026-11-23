/**
 * @jest-environment node
 */
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHeadlessAuthRuntime } from '../auth/runtime';
import { loadServerConfig } from '../config';
import { request, startHarness } from './helpers/serverHarness';

/** 设置会话 Cookie */
const sessionCookie = (
  name: string,
  token: string,
): Record<string, string> => ({
  cookie: `${name}=${encodeURIComponent(token)}`,
});

describe('Cookie 会话 CSRF 防护', () => {
  let tempDir = '';
  let runtime: ReturnType<typeof createHeadlessAuthRuntime>;
  let cookieName = '';

  beforeEach(() => {
    tempDir = mkdtempSync(path.join(os.tmpdir(), 'yuna-csrf-'));
    const config = loadServerConfig({
      env: {
        YUNA_DATA_DIR: tempDir,
        YUNA_AUTH_TOKEN: 'secret-token',
        YUNA_AUTH_DOWNLOADER_GROUPS: 'developers',
      },
      cwd: tempDir,
    });
    runtime = createHeadlessAuthRuntime(config.auth);
    cookieName = config.auth.cookie.name;
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  /** 签发下载者会话 */
  const issueSession = () =>
    runtime.issueSession({
      provider: 'ldap',
      subject: 'alice',
      username: 'alice',
      displayName: 'Alice',
      email: 'alice@example.com',
      groups: ['developers'],
    });

  it('跨站 Origin 的 Cookie 写请求返回 403 并写审计', async () => {
    const session = issueSession();
    const harness = await startHarness({}, undefined, undefined, runtime);
    try {
      const rejected = await request(harness.port, '/api/auth/logout', {
        method: 'POST',
        headers: {
          ...sessionCookie(cookieName, session.token),
          origin: 'https://evil.example',
        },
      });
      expect(rejected.status).toBe(403);
      expect(
        (rejected.body?.error as { code?: string } | undefined)?.code,
      ).toBe('CSRF_REJECTED');

      await new Promise<void>((resolve) => setImmediate(() => resolve()));
      const audit = await runtime.audit.query({
        offset: 0,
        limit: 10,
        action: 'permission.denied',
        outcome: null,
        principalId: null,
        from: null,
        to: null,
      });
      expect(
        audit.entries.some((entry) => entry.target === 'csrf'),
      ).toBe(true);
    } finally {
      await new Promise<void>((resolve) => harness.server.close(() => resolve()));
    }
  });

  it('同源 Origin 的 Cookie 写请求放行', async () => {
    const session = issueSession();
    const harness = await startHarness({}, undefined, undefined, runtime);
    try {
      const accepted = await request(harness.port, '/api/auth/logout', {
        method: 'POST',
        headers: {
          ...sessionCookie(cookieName, session.token),
          origin: `http://127.0.0.1:${harness.port}`,
        },
      });
      expect(accepted.status).toBe(200);
    } finally {
      await new Promise<void>((resolve) => harness.server.close(() => resolve()));
    }
  });

  it('Sec-Fetch-Site 跨站时拒绝，同源时放行', async () => {
    const crossSession = issueSession();
    const sameSession = issueSession();
    const harness = await startHarness({}, undefined, undefined, runtime);
    try {
      const rejected = await request(harness.port, '/api/auth/logout', {
        method: 'POST',
        headers: {
          ...sessionCookie(cookieName, crossSession.token),
          'sec-fetch-site': 'cross-site',
        },
      });
      expect(rejected.status).toBe(403);

      const accepted = await request(harness.port, '/api/auth/logout', {
        method: 'POST',
        headers: {
          ...sessionCookie(cookieName, sameSession.token),
          'sec-fetch-site': 'same-origin',
        },
      });
      expect(accepted.status).toBe(200);
    } finally {
      await new Promise<void>((resolve) => harness.server.close(() => resolve()));
    }
  });

  it('Bearer 令牌请求不受 CSRF 限制', async () => {
    const session = issueSession();
    const harness = await startHarness({}, undefined, undefined, runtime);
    try {
      const accepted = await request(harness.port, '/api/auth/logout', {
        method: 'POST',
        headers: {
          ...sessionCookie(cookieName, session.token),
          authorization: 'Bearer secret-token',
          origin: 'https://evil.example',
        },
      });
      expect(accepted.status).toBe(200);
    } finally {
      await new Promise<void>((resolve) => harness.server.close(() => resolve()));
    }
  });

  it('缺少来源头时按 SameSite 兜底放行非浏览器客户端', async () => {
    const session = issueSession();
    const harness = await startHarness({}, undefined, undefined, runtime);
    try {
      const accepted = await request(harness.port, '/api/auth/logout', {
        method: 'POST',
        headers: sessionCookie(cookieName, session.token),
      });
      expect(accepted.status).toBe(200);
    } finally {
      await new Promise<void>((resolve) => harness.server.close(() => resolve()));
    }
  });
});
