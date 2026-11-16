/** @jest-environment node */
import fsp from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import express from 'express';
import { errorHandler } from '../middleware/errorHandler';
import { createAuthMiddleware } from '../middleware/auth';
import { createPluginsRouter } from '../routes/plugins';
import { createHeadlessPluginManager } from '../core/plugins/manager';
import { createMemoryPluginStore } from '../core/plugins/store';
import { request } from './helpers/serverHarness';
import {
  createManifest,
  createTempDir,
  createTestKeyPair,
  signPluginDirectory,
  toTrustedKey,
  writePluginDirectory,
} from './helpers/pluginFixtures';

/** 路由测试脚本 */
const routeScript = `
  yuna.commands.register('echo', function (payload) { return payload; });
  yuna.commands.register('internal', function () { return { ok: true }; });
`;

describe('headless plugin routes', () => {
  let root = '';
  let server: http.Server | null = null;
  let port = 0;
  const pair = createTestKeyPair();
  const headers = { authorization: 'Bearer secret-token' };

  beforeEach(async () => {
    root = await createTempDir('plugin-routes');
    const manager = createHeadlessPluginManager({
      baseDir: path.join(root, 'plugins'),
      store: createMemoryPluginStore(),
      trustedKeys: [toTrustedKey(pair)],
      now: () => 1_700_000_000_000,
      timeoutMs: 500,
    });
    const app = express();
    app.use(express.json({ limit: '100kb' }));
    app.use(
      '/api',
      createAuthMiddleware({ token: 'secret-token', bindLoopback: true }),
      createPluginsRouter({ plugins: manager }),
    );
    app.use(errorHandler);
    server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server?.listen(0, '127.0.0.1', () => resolve());
    });
    port = (server.address() as AddressInfo).port;
  });

  afterEach(async () => {
    await new Promise<void>((resolve, reject) => {
      if (!server) {
        resolve();
        return;
      }
      server.close((error) => (error ? reject(error) : resolve()));
    });
    server = null;
    await fsp.rm(root, { recursive: true, force: true });
  });

  const makePlugin = async (
    id: string,
    overrides: Record<string, unknown> = {},
    source = routeScript,
  ) => {
    const manifest = createManifest({
      id,
      name: id,
      permissions: ['log'],
      hooks: ['beforeCreate'],
      commands: [
        { id: 'echo', title: '回显', public: true },
        { id: 'internal', title: '内部', public: false },
      ],
      ...overrides,
    });
    const directory = await writePluginDirectory(
      path.join(root, id),
      manifest,
      source,
    );
    await signPluginDirectory(
      directory,
      { id: String(manifest.id), version: String(manifest.version) },
      pair,
    );
    return directory;
  };

  it('拒绝未授权访问且不绕过鉴权', async () => {
    const unauthorized = await request(port, '/api/plugins');
    expect(unauthorized.status).toBe(401);
    const authorized = await request(port, '/api/plugins', {
      headers,
    });
    expect(authorized.status).toBe(200);
  });

  it('完成安装、列表、详情、诊断、启停、命令与卸载', async () => {
    const source = await makePlugin('plugin.route');
    const installed = await request(port, '/api/plugins/install', {
      method: 'POST',
      headers,
      body: { sourcePath: source },
    });
    expect(installed.status).toBe(201);
    expect(
      (installed.body?.plugin as { manifest: { id: string } }).manifest.id,
    ).toBe('plugin.route');

    const list = await request(port, '/api/plugins', { headers });
    expect((list.body?.plugins as unknown[]).length).toBe(1);

    const detail = await request(port, '/api/plugins/plugin.route', {
      headers,
    });
    expect(detail.status).toBe(200);

    const nextSource = await makePlugin('plugin.route', {
      version: '1.1.0',
    });
    const updated = await request(
      port,
      '/api/plugins/plugin.route/update',
      {
        method: 'POST',
        headers,
        body: { sourcePath: nextSource },
      },
    );
    expect(updated.status).toBe(200);
    expect(
      (updated.body?.plugin as { manifest: { version: string } }).manifest
        .version,
    ).toBe('1.1.0');

    const diagnostics = await request(port, '/api/plugins/diagnostics', {
      headers,
    });
    expect(
      (diagnostics.body?.diagnostics as { totals: { installed: number } })
        .totals.installed,
    ).toBe(1);

    const disabled = await request(
      port,
      '/api/plugins/plugin.route/disable',
      { method: 'POST', headers },
    );
    expect(disabled.status).toBe(200);
    const enabled = await request(port, '/api/plugins/plugin.route/enable', {
      method: 'POST',
      headers,
    });
    expect(enabled.status).toBe(200);

    const publicCommand = await request(
      port,
      '/api/plugins/commands/execute',
      {
        method: 'POST',
        headers,
        body: { name: 'plugin.route.echo', args: { text: 'hi' } },
      },
    );
    expect(publicCommand.status).toBe(200);
    expect(publicCommand.body?.value).toEqual({ text: 'hi' });

    const privateCommand = await request(
      port,
      '/api/plugins/commands/execute',
      {
        method: 'POST',
        headers,
        body: { name: 'plugin.route.internal', args: {} },
      },
    );
    expect(privateCommand.status).toBe(403);

    const removed = await request(port, '/api/plugins/plugin.route', {
      method: 'DELETE',
      headers,
    });
    expect(removed.status).toBe(200);
    const missing = await request(port, '/api/plugins/plugin.route', {
      headers,
    });
    expect(missing.status).toBe(404);
  });

  it('返回清晰错误码与二次确认', async () => {
    const badBody = await request(port, '/api/plugins/install', {
      method: 'POST',
      headers,
      body: {},
    });
    expect(badBody.status).toBe(400);
    expect(
      (badBody.body?.error as { code: string }).code,
    ).toBe('INVALID_BODY');

    const source = await makePlugin('plugin.consent');
    const consent = await request(port, '/api/plugins/install', {
      method: 'POST',
      headers,
      body: { sourcePath: source, requireConsent: true },
    });
    expect(consent.status).toBe(409);
    expect(
      (consent.body?.error as { code: string }).code,
    ).toBe('PLUGIN_CONSENT_REQUIRED');

    const badCommand = await request(
      port,
      '/api/plugins/commands/execute',
      {
        method: 'POST',
        headers,
        body: { name: 'not-qualified' },
      },
    );
    expect(badCommand.status).toBe(400);
  });
});
