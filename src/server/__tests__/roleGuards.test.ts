/**
 * @jest-environment node
 */
import { request } from './helpers/serverHarness';
import {
  startRoleGuardHarness,
  type RoleGuardHarness,
} from './helpers/roleGuardHarness';

/** 越权写操作用例 */
interface DeniedCase {
  /** 路由目标 */
  target: string;
  /** 请求方法 */
  method: string;
  /** 请求路径 */
  path: string;
  /** 请求体 */
  body?: unknown;
}

/** 管理员级写操作路径 */
const PRIVILEGED_PATHS: DeniedCase[] = [
  {
    target: 'settings',
    method: 'PUT',
    path: '/api/settings',
    body: { proxyUrl: '' },
  },
  {
    target: 'settings',
    method: 'PUT',
    path: '/api/trackers/blacklist',
    body: { blacklist: [] },
  },
  { target: 'nat', method: 'POST', path: '/api/nat/diagnostics/run' },
  { target: 'geoip', method: 'POST', path: '/api/geoip/reload' },
  { target: 'speedLimit', method: 'POST', path: '/api/speed-limit/recompute' },
  {
    target: 'plugins',
    method: 'POST',
    path: '/api/plugins/install',
    body: { sourcePath: '/nonexistent-plugin' },
  },
  { target: 'diagnostics', method: 'GET', path: '/api/diagnostics' },
  { target: 'metrics', method: 'GET', path: '/api/metrics' },
];

/** 媒体写操作路径，downloader 可访问自己的任务 */
const MEDIA_PATH: DeniedCase = {
  target: 'media',
  method: 'POST',
  path: '/api/media',
  body: { url: 'https://cdn.example.com/movie.m3u8' },
};

/** 当前主体被拒绝的路由集合 */
const viewerPaths = [...PRIVILEGED_PATHS, MEDIA_PATH];

describe('Headless 角色写权限门禁', () => {
  let harness: RoleGuardHarness;

  beforeAll(async () => {
    harness = await startRoleGuardHarness();
  });

  afterAll(async () => {
    await harness.close();
  });

  /** 会话 Cookie 头 */
  const cookieHeaders = (token: string): Record<string, string> => ({
    cookie: `${harness.config.auth.cookie.name}=${token}`,
  });

  /** 断言响应为 403 权限拒绝 */
  const expectDenied = (
    response: { status: number; body: Record<string, unknown> | null },
  ): void => {
    expect(response.status).toBe(403);
    expect(
      (response.body?.error as { code?: string } | undefined)?.code,
    ).toBe('PERMISSION_DENIED');
  };

  it('会话角色符合 viewer/downloader/admin 矩阵', () => {
    expect(harness.viewerSession.principal.roles).toEqual(['viewer']);
    expect(harness.downloaderSession.principal.roles).toEqual(['downloader']);
    expect(harness.adminSession.principal.roles).toEqual(['admin']);
  });

  it('viewer 拒绝全部管理面与媒体写操作', async () => {
    const headers = cookieHeaders(harness.viewerSession.token);
    for (const item of viewerPaths) {
      const response = await request(harness.port, item.path, {
        method: item.method,
        headers,
        body: item.body,
      });
      expectDenied(response);
    }
  });

  it('downloader 拒绝管理面写操作但可创建自己的媒体任务', async () => {
    const headers = cookieHeaders(harness.downloaderSession.token);
    for (const item of PRIVILEGED_PATHS) {
      const response = await request(harness.port, item.path, {
        method: item.method,
        headers,
        body: item.body,
      });
      expectDenied(response);
    }
    const media = await request(harness.port, MEDIA_PATH.path, {
      method: MEDIA_PATH.method,
      headers,
      body: MEDIA_PATH.body,
    });
    expect(media.status).not.toBe(403);
    expect(media.status).toBeLessThan(400);
  });

  it('任务检查器遵循任务归属校验', async () => {
    const denied = await request(
      harness.port,
      '/api/tasks/0123456789abcdef/inspector',
      { headers: cookieHeaders(harness.viewerSession.token) },
    );
    expectDenied(denied);

    const allowed = await request(
      harness.port,
      '/api/tasks/0123456789abcdef/inspector',
      { headers: cookieHeaders(harness.adminSession.token) },
    );
    expect(allowed.status).toBe(200);
    expect(
      (allowed.body?.task as { trackers?: unknown[] } | undefined)?.trackers,
    ).toHaveLength(1);
  });

  it('越权拒绝写入 permission.denied 审计', async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
    const audit = await harness.runtime.audit.query({
      offset: 0,
      limit: 50,
      action: 'permission.denied',
      outcome: null,
      principalId: harness.viewerSession.principal.id,
      from: null,
      to: null,
    });
    expect(audit.total).toBeGreaterThanOrEqual(viewerPaths.length);
    const targets = new Set(audit.entries.map((item) => item.target));
    for (const item of viewerPaths) {
      expect(targets.has(item.target)).toBe(true);
    }
  });

  it('admin 与会话 operator 允许访问管理员写路径', async () => {
    const pluginDir = await harness.createSignedPlugin('plugin.admin');
    const cases = viewerPaths.map((item) =>
      item.target === 'plugins'
        ? { ...item, body: { sourcePath: pluginDir } }
        : item,
    );
    const headers = cookieHeaders(harness.adminSession.token);
    for (const item of cases) {
      const response = await request(harness.port, item.path, {
        method: item.method,
        headers,
        body: item.body,
      });
      expect(response.status).not.toBe(403);
      expect(response.status).toBeLessThan(400);
    }
  });

  it('operator 令牌与 admin 同等放行', async () => {
    const pluginDir = await harness.createSignedPlugin('plugin.operator');
    const cases = viewerPaths.map((item) =>
      item.target === 'plugins'
        ? { ...item, body: { sourcePath: pluginDir } }
        : item,
    );
    const headers = { authorization: 'Bearer secret-token' };
    for (const item of cases) {
      const response = await request(harness.port, item.path, {
        method: item.method,
        headers,
        body: item.body,
      });
      expect(response.status).not.toBe(403);
      expect(response.status).toBeLessThan(400);
    }
  });
});
