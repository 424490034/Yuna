/**
 * @jest-environment node
 */
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { authHeaders, request, startHarness } from './helpers/serverHarness';

/** 测试根目录 */
let root = '';
/** 允许浏览目录 */
let allowed = '';
/** 白名单外目录 */
let outside = '';
/** 当前测试服务 */
let server: http.Server | null = null;
/** 当前测试端口 */
let port = 0;

describe('settings directory browser route', () => {
  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-dir-browser-'));
    allowed = path.join(root, 'downloads');
    outside = path.join(root, 'outside');
    await fs.mkdir(path.join(allowed, 'sub'), { recursive: true });
    await fs.mkdir(path.join(allowed, '.hidden'), { recursive: true });
    await fs.mkdir(outside, { recursive: true });
    await fs.writeFile(path.join(allowed, 'file.txt'), 'hello');
    const harness = await startHarness({
      downloadDir: allowed,
      allowedDirs: [allowed],
    });
    server = harness.server;
    port = harness.port;
  });

  afterEach(async () => {
    if (server) {
      await new Promise<void>((resolve) => server?.close(() => resolve()));
      server = null;
    }
    await fs.rm(root, { recursive: true, force: true });
  });

  it('要求鉴权与 operator/admin 角色', async () => {
    const unauthorized = await request(
      port,
      `/api/settings/directories?path=${encodeURIComponent(allowed)}`,
    );
    expect(unauthorized.status).toBe(401);
  });

  it('列出允许目录下的子目录并返回根目录', async () => {
    const response = await request(
      port,
      `/api/settings/directories?path=${encodeURIComponent(allowed)}`,
      { headers: authHeaders },
    );
    expect(response.status).toBe(200);
    const listing = response.body?.listing as
      | {
          path: string;
          parentPath: string | null;
          entries: Array<{ name: string; kind: string }>;
          breadcrumbs: Array<{ name: string; path: string }>;
        }
      | undefined;
    expect(listing?.path).toBe(path.resolve(allowed));
    expect(listing?.parentPath).toBeNull();
    expect(listing?.breadcrumbs).toHaveLength(1);
    expect(listing?.entries.map((entry) => entry.name)).toEqual(['sub']);
    expect(listing?.entries[0].kind).toBe('directory');
    expect(response.body?.roots).toEqual([
      { name: 'downloads', path: path.resolve(allowed) },
    ]);
  });

  it('隐藏目录与普通文件按参数过滤', async () => {
    const withHidden = await request(
      port,
      `/api/settings/directories?path=${encodeURIComponent(allowed)}&hidden=1&files=1`,
      { headers: authHeaders },
    );
    expect(withHidden.status).toBe(200);
    const entries = (
      withHidden.body?.listing as
        | { entries: Array<{ name: string; kind: string }> }
        | undefined
    )?.entries;
    const names = (entries ?? []).map((entry) => entry.name);
    expect(names).toContain('.hidden');
    expect(names).toContain('file.txt');
    expect(entries?.find((entry) => entry.name === 'file.txt')?.kind).toBe(
      'file',
    );
  });

  it('拒绝白名单之外的路径与相对路径', async () => {
    const escaped = await request(
      port,
      `/api/settings/directories?path=${encodeURIComponent(outside)}`,
      { headers: authHeaders },
    );
    expect(escaped.status).toBe(400);
    expect(
      (escaped.body?.error as { code?: string } | undefined)?.code,
    ).toBe('DIRECTORY_NOT_ALLOWED');

    const relative = await request(
      port,
      '/api/settings/directories?path=downloads',
      { headers: authHeaders },
    );
    expect(relative.status).toBe(400);
    expect(
      (relative.body?.error as { code?: string } | undefined)?.code,
    ).toBe('DIRECTORY_NOT_ABSOLUTE');
  });

  it('拒绝通过符号链接逃逸白名单', async () => {
    const link = path.join(allowed, 'escape');
    try {
      await fs.symlink(
        outside,
        link,
        process.platform === 'win32' ? 'junction' : 'dir',
      );
    } catch {
      return;
    }

    const listing = await request(
      port,
      `/api/settings/directories?path=${encodeURIComponent(allowed)}`,
      { headers: authHeaders },
    );
    expect(listing.status).toBe(200);
    const names = (
      (listing.body?.listing as
        | { entries: Array<{ name: string }> }
        | undefined)?.entries ?? []
    ).map((entry) => entry.name);
    expect(names).not.toContain('escape');

    const direct = await request(
      port,
      `/api/settings/directories?path=${encodeURIComponent(link)}`,
      { headers: authHeaders },
    );
    expect(direct.status).toBe(400);
    expect(
      (direct.body?.error as { code?: string } | undefined)?.code,
    ).toBe('DIRECTORY_NOT_ALLOWED');
  });

  it('目录不存在时返回 404', async () => {
    const missing = path.join(allowed, 'missing');
    const response = await request(
      port,
      `/api/settings/directories?path=${encodeURIComponent(missing)}`,
      { headers: authHeaders },
    );
    expect(response.status).toBe(404);
    expect(
      (response.body?.error as { code?: string } | undefined)?.code,
    ).toBe('DIRECTORY_NOT_FOUND');
  });
});
