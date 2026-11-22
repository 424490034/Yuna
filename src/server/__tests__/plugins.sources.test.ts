/** @jest-environment node */
import { createHash } from 'node:crypto';
import fsp from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import express from 'express';
import { createAuthMiddleware } from '../middleware/auth';
import { errorHandler } from '../middleware/errorHandler';
import { createHeadlessPluginManager } from '../core/plugins/manager';
import { createMemoryPluginStore } from '../core/plugins/store';
import type { HeadlessPluginManagerOptions } from '../core/plugins/types';
import { createPluginsRouter } from '../routes/plugins';
import {
  createSignedPluginZip,
  createTempDir,
  createTestKeyPair,
  toTrustedKey,
  zipPluginDirectory,
} from './helpers/pluginFixtures';
import { request } from './helpers/serverHarness';

/** 公网主机解析桩 */
const publicResolveHost = async (): Promise<string[]> => ['93.184.216.34'];

/** 打包 fetch 返回值 */
const toFetch = (mock: jest.Mock): typeof fetch =>
  mock as unknown as typeof fetch;

/** 转换为独立 ArrayBuffer 请求体 */
const toBody = (buffer: Buffer): ArrayBuffer => {
  const body = new ArrayBuffer(buffer.byteLength);
  new Uint8Array(body).set(buffer);
  return body;
};

describe('headless plugin install sources', () => {
  const pair = createTestKeyPair();
  const headers = { authorization: 'Bearer secret-token' };
  let root = '';
  let server: http.Server | null = null;

  beforeEach(async () => {
    root = await createTempDir('plugin-sources');
    server = null;
  });

  afterEach(async () => {
    await new Promise<void>((resolve, reject) => {
      if (!server) {
        resolve();
        return;
      }
      server.close((error) => (error ? reject(error) : resolve()));
    });
    await fsp.rm(root, { recursive: true, force: true });
  });

  /** 创建管理器 */
  const createManager = (
    overrides: Partial<HeadlessPluginManagerOptions> = {},
  ) =>
    createHeadlessPluginManager({
      baseDir: path.join(root, 'plugins'),
      store: createMemoryPluginStore(),
      trustedKeys: [toTrustedKey(pair)],
      resolveHost: publicResolveHost,
      now: () => 1_700_000_000_000,
      ...overrides,
    });

  /** 启动测试服务 */
  const startServer = async (
    manager: ReturnType<typeof createHeadlessPluginManager>,
    maxUploadBytes?: number,
  ): Promise<number> => {
    const app = express();
    app.use(express.json({ limit: '100kb' }));
    app.use(
      '/api',
      createAuthMiddleware({ token: 'secret-token', bindLoopback: true }),
      createPluginsRouter({
        plugins: manager,
        ...(maxUploadBytes !== undefined ? { maxUploadBytes } : {}),
      }),
    );
    app.use(errorHandler);
    server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server?.listen(0, '127.0.0.1', () => resolve());
    });
    return (server.address() as AddressInfo).port;
  };

  it('从 URL 下载安装并记录来源', async () => {
    const zip = await createSignedPluginZip(root, 'plugin.url', pair, {
      version: '1.0.0',
    });
    const fetchImpl = jest.fn(() =>
      Promise.resolve(new Response(toBody(zip.buffer), { status: 200 })),
    );
    const manager = createManager({ fetchImpl: toFetch(fetchImpl) });
    const port = await startServer(manager);
    const url = 'https://plugins.example.com/plugin-url.zip';

    const installed = await request(port, '/api/plugins/install', {
      method: 'POST',
      headers,
      body: { url },
    });

    expect(installed.status).toBe(201);
    expect(
      (installed.body?.record as { sourcePath: string }).sourcePath,
    ).toBe(url);
    expect(manager.get('plugin.url')?.manifest.version).toBe('1.0.0');
  });

  it('上传 zip 安装并限制非法文件名', async () => {
    const zip = await createSignedPluginZip(root, 'plugin.upload', pair);
    const manager = createManager();
    const port = await startServer(manager);

    const installed = await request(
      port,
      '/api/plugins/install/upload?filename=plugin-upload.zip',
      {
        method: 'POST',
        headers: { ...headers, 'content-type': 'application/zip' },
        rawBody: zip.buffer,
      },
    );
    expect(installed.status).toBe(201);
    expect(
      (installed.body?.record as { sourcePath: string }).sourcePath,
    ).toBe('upload:plugin-upload.zip');

    const invalid = await request(
      port,
      `/api/plugins/install/upload?filename=${encodeURIComponent('../x.zip')}`,
      {
        method: 'POST',
        headers: { ...headers, 'content-type': 'application/zip' },
        rawBody: zip.buffer,
      },
    );
    expect(invalid.status).toBe(400);
    expect(
      (invalid.body?.error as { code: string }).code,
    ).toBe('PLUGIN_UPLOAD_INVALID_NAME');
  });

  it('从注册表下载安装并复用市场源', async () => {
    const zip = await createSignedPluginZip(root, 'plugin.registry', pair);
    const baseDir = path.join(root, 'plugins');
    await fsp.mkdir(baseDir, { recursive: true });
    await fsp.writeFile(
      path.join(baseDir, 'marketplace-source.json'),
      JSON.stringify({
        url: 'https://registry.example.com/index.json',
        channel: 'stable',
      }),
      'utf8',
    );
    const sha256 = createHash('sha256').update(zip.buffer).digest('hex');
    const indexRaw = JSON.stringify({
      schemaVersion: 1,
      plugins: [
        {
          id: 'plugin.registry',
          name: '注册表插件',
          version: '1.0.0',
          description: 'demo',
          author: 'tester',
          tags: [],
          package: {
            url: 'https://cdn.example.com/plugin-registry.zip',
            sha256,
            size: zip.buffer.length,
          },
          channel: 'stable',
        },
      ],
    });
    const fetchImpl = jest.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('.sig')) {
        return Promise.resolve(new Response(null, { status: 404 }));
      }
      if (url === 'https://registry.example.com/index.json') {
        return Promise.resolve(new Response(indexRaw, { status: 200 }));
      }
      if (url === 'https://cdn.example.com/plugin-registry.zip') {
        return Promise.resolve(new Response(toBody(zip.buffer), { status: 200 }));
      }
      return Promise.resolve(new Response('', { status: 404 }));
    });
    const manager = createManager({
      fetchImpl: toFetch(fetchImpl),
      allowUnsigned: true,
    });
    const port = await startServer(manager);

    const installed = await request(port, '/api/plugins/install', {
      method: 'POST',
      headers,
      body: { registry: { id: 'plugin.registry' } },
    });

    expect(installed.status).toBe(201);
    expect(
      (installed.body?.record as { sourcePath: string }).sourcePath,
    ).toBe('registry:plugin.registry@1.0.0');
  });

  it('拒绝注册表条目与包身份不一致', async () => {
    const zip = await createSignedPluginZip(root, 'plugin.other', pair, {
      version: '2.0.0',
    });
    const baseDir = path.join(root, 'plugins');
    await fsp.mkdir(baseDir, { recursive: true });
    await fsp.writeFile(
      path.join(baseDir, 'marketplace-source.json'),
      JSON.stringify({
        url: 'https://registry.example.com/index.json',
        channel: 'stable',
      }),
      'utf8',
    );
    const sha256 = createHash('sha256').update(zip.buffer).digest('hex');
    const indexRaw = JSON.stringify({
      schemaVersion: 1,
      plugins: [
        {
          id: 'plugin.registry',
          name: '注册表插件',
          version: '1.0.0',
          description: 'demo',
          author: 'tester',
          tags: [],
          package: {
            url: 'https://cdn.example.com/plugin-other.zip',
            sha256,
            size: zip.buffer.length,
          },
          channel: 'stable',
        },
      ],
    });
    const fetchImpl = jest.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('.sig')) {
        return Promise.resolve(new Response(null, { status: 404 }));
      }
      if (url === 'https://registry.example.com/index.json') {
        return Promise.resolve(new Response(indexRaw, { status: 200 }));
      }
      if (url === 'https://cdn.example.com/plugin-other.zip') {
        return Promise.resolve(new Response(toBody(zip.buffer), { status: 200 }));
      }
      return Promise.resolve(new Response('', { status: 404 }));
    });
    const manager = createManager({
      fetchImpl: toFetch(fetchImpl),
      allowUnsigned: true,
    });
    const port = await startServer(manager);

    const installed = await request(port, '/api/plugins/install', {
      method: 'POST',
      headers,
      body: { registry: { id: 'plugin.registry' } },
    });

    expect(installed.status).toBe(400);
    expect((installed.body?.error as { code: string }).code).toBe(
      'PLUGIN_INVALID_MANIFEST',
    );
    expect(manager.get('plugin.other')).toBeUndefined();
  });

  it('拒绝非法协议与超限/重定向过多的 URL', async () => {
    const zip = await createSignedPluginZip(root, 'plugin.bad', pair);
    const invalidFetch = jest.fn();
    const invalid = createManager({
      fetchImpl: toFetch(invalidFetch),
    }).installSource({ type: 'url', url: 'ftp://plugins.example.com/a.zip' });
    await expect(invalid).rejects.toMatchObject({
      code: 'PLUGIN_SOURCE_UNSUPPORTED_URL',
    });
    expect(invalidFetch).not.toHaveBeenCalled();

    const largeFetch = jest.fn(() =>
      Promise.resolve(new Response(toBody(zip.buffer), { status: 200 })),
    );
    await expect(
      createManager({
        fetchImpl: toFetch(largeFetch),
        maxSourceBytes: 64,
      }).installSource({
        type: 'url',
        url: 'https://plugins.example.com/large.zip',
      }),
    ).rejects.toMatchObject({ code: 'PLUGIN_SOURCE_TOO_LARGE' });

    const redirectFetch = jest.fn((_input: RequestInfo | URL) =>
      Promise.resolve(
        new Response(null, {
          status: 302,
          headers: { location: 'https://plugins.example.com/next.zip' },
        }),
      ),
    );
    await expect(
      createManager({
        fetchImpl: toFetch(redirectFetch),
        maxSourceRedirects: 1,
      }).installSource({
        type: 'url',
        url: 'https://plugins.example.com/redirect.zip',
      }),
    ).rejects.toMatchObject({ code: 'PLUGIN_SOURCE_REDIRECT_LIMIT' });
  });

  it('上传超限包返回稳定错误码', async () => {
    const manager = createManager({ maxSourceBytes: 8 });
    await expect(
      manager.installSource({
        type: 'upload',
        fileName: 'large.zip',
        content: Buffer.alloc(9, 1),
      }),
    ).rejects.toMatchObject({ code: 'PLUGIN_UPLOAD_TOO_LARGE' });
  });

  it('签名失败不留下安装目录，存储失败回滚已移动包', async () => {
    const zip = await createSignedPluginZip(root, 'plugin.bad-sign', pair);
    const tamperedDir = path.join(root, 'tampered');
    await fsp.cp(zip.directory, tamperedDir, { recursive: true });
    await fsp.appendFile(path.join(tamperedDir, 'main.js'), '\n// tampered');
    const badZip = path.join(root, 'plugin-bad-sign.zip');
    await zipPluginDirectory(tamperedDir, badZip);
    const badBuffer = await fsp.readFile(badZip);
    const manager = createManager();
    await expect(
      manager.installSource({
        type: 'upload',
        fileName: 'bad.zip',
        content: badBuffer,
      }),
    ).rejects.toMatchObject({ code: 'PLUGIN_SIGNATURE_INVALID' });
    expect(manager.get('plugin.bad-sign')).toBeUndefined();
    const paths = manager.getPaths();
    const rollbackEntries = await fsp
      .readdir(paths.packageRoot)
      .catch(() => [] as string[]);
    expect(rollbackEntries).not.toContain('plugin.bad-sign');

    const store = createMemoryPluginStore();
    const failingStore = {
      load: store.load,
      save: () => {
        throw new Error('disk full');
      },
    };
    const failing = createManager({ store: failingStore });
    await expect(
      failing.installSource({
        type: 'upload',
        fileName: 'ok.zip',
        content: zip.buffer,
      }),
    ).rejects.toMatchObject({ code: 'PLUGIN_STORE_FAILED' });
    const storeEntries = await fsp
      .readdir(failing.getPaths().packageRoot)
      .catch(() => [] as string[]);
    expect(storeEntries).not.toContain('plugin.bad-sign');
  });

  it('注册表未配置或条目不存在时返回明确错误', async () => {
    const unconfigured = createManager().installSource({
      type: 'registry',
      id: 'plugin.missing',
    });
    await expect(unconfigured).rejects.toMatchObject({
      code: 'PLUGIN_REGISTRY_UNAVAILABLE',
    });

    const baseDir = path.join(root, 'plugins');
    await fsp.mkdir(baseDir, { recursive: true });
    await fsp.writeFile(
      path.join(baseDir, 'marketplace-source.json'),
      JSON.stringify({
        url: 'https://registry.example.com/index.json',
        channel: 'stable',
      }),
      'utf8',
    );
    const fetchImpl = jest.fn(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({ schemaVersion: 1, plugins: [] }),
          { status: 200 },
        ),
      ),
    );
    await expect(
      createManager({
        fetchImpl: toFetch(fetchImpl),
        allowUnsigned: true,
      }).installSource({ type: 'registry', id: 'plugin.missing' }),
    ).rejects.toMatchObject({
      code: 'PLUGIN_REGISTRY_ENTRY_NOT_FOUND',
    });
  });
});
