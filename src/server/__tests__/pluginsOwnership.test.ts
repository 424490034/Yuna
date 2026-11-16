/** @jest-environment node */
import fsp from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import express from 'express';
import { createExternalPluginRecordStore } from '../../main/utils/downloadPlugins/external/recordStore';
import {
  OPERATOR_PRINCIPAL_ID,
  type Principal,
} from '../auth/principal';
import type { Role } from '../auth/roles';
import { createHeadlessPluginManager } from '../core/plugins/manager';
import {
  createFilePluginStore,
  createMemoryPluginStore,
} from '../core/plugins/store';
import { errorHandler } from '../middleware/errorHandler';
import { createPluginsRouter } from '../routes/plugins';
import {
  createManifest,
  createTempDir,
  createTestKeyPair,
  signPluginDirectory,
  toTrustedKey,
  writePluginDirectory,
} from './helpers/pluginFixtures';
import { request } from './helpers/serverHarness';

/** 创建测试身份 */
const createPrincipal = (
  id: string,
  roles: Role[],
  tenantId: string,
): Principal => ({
  id,
  kind: 'user',
  username: id,
  displayName: id,
  tenantId,
  roles,
  source: 'session',
  provider: 'oidc',
});

/** 路由测试身份 */
const principals: Record<string, Principal> = {
  alice: createPrincipal('user:alice', ['downloader'], 'tenant-a'),
  bob: createPrincipal('user:bob', ['downloader'], 'tenant-b'),
  admin: createPrincipal('user:admin', ['admin'], 'tenant-a'),
  operator: createPrincipal(OPERATOR_PRINCIPAL_ID, ['operator'], 'default'),
};

/**
 * 读取响应错误码
 * @param body 响应体
 * @returns 错误码
 */
const readErrorCode = (body: Record<string, unknown> | null): string => {
  const error = body?.error;
  if (!error || typeof error !== 'object') {
    return '';
  }
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' ? code : '';
};

describe('插件安装记录归属', () => {
  let root = '';

  beforeEach(async () => {
    root = await createTempDir('plugin-ownership');
  });

  afterEach(async () => {
    await fsp.rm(root, { recursive: true, force: true });
  });

  it('安装写入归属，更新保留原归属且调用方不能改写', async () => {
    const pair = createTestKeyPair();
    const baseDir = path.join(root, 'plugins');
    const statePath = path.join(root, 'state.json');
    const createManager = () =>
      createHeadlessPluginManager({
        baseDir,
        store: createFilePluginStore(statePath),
        trustedKeys: [toTrustedKey(pair)],
        now: () => 1_700_000_000_000,
      });

    /** 写入带签名的插件目录 */
    const makePlugin = async (version: string): Promise<string> => {
      const manifest = createManifest({
        id: 'plugin.owner',
        name: 'plugin.owner',
        version,
        permissions: ['log'],
        hooks: ['beforeCreate'],
      });
      const directory = await writePluginDirectory(
        path.join(root, 'source', version),
        manifest,
      );
      await signPluginDirectory(
        directory,
        { id: String(manifest.id), version: String(manifest.version) },
        pair,
      );
      return directory;
    };

    const manager = createManager();
    const installed = await manager.install(await makePlugin('1.0.0'), {
      owner: { id: 'user:alice', tenantId: 'tenant-a' },
    });
    expect(installed.record.ownerId).toBe('user:alice');
    expect(installed.record.tenantId).toBe('tenant-a');

    const reloaded = createManager();
    expect(reloaded.get('plugin.owner')?.record.ownerId).toBe('user:alice');
    expect(reloaded.get('plugin.owner')?.record.tenantId).toBe('tenant-a');

    const updated = await reloaded.update('plugin.owner', await makePlugin('1.1.0'), {
      owner: { id: 'user:mallory', tenantId: 'tenant-b' },
    });
    expect(updated.record.ownerId).toBe('user:alice');
    expect(updated.record.tenantId).toBe('tenant-a');
    expect(reloaded.get('plugin.owner')?.record.ownerId).toBe('user:alice');

    manager.dispose();
    reloaded.dispose();
  });

  it('旧安装记录读取时归一化为内置操作员归属', async () => {
    const pair = createTestKeyPair();
    const statePath = path.join(root, 'legacy-state.json');
    const manifest = createManifest({ id: 'plugin.legacy' });
    const legacyState = {
      version: 1,
      plugins: {
        'plugin.legacy': {
          manifest,
          record: {
            id: 'plugin.legacy',
            version: '1.0.0',
            sourceType: 'directory',
            sourcePath: '',
            packageDir: path.join(root, 'packages', 'plugin.legacy', '1.0.0'),
            digest: 'a'.repeat(64),
            signatureStatus: 'missing',
            installedAt: 1,
            updatedAt: 1,
            grants: {},
          },
          enabled: true,
          config: {},
          storage: {},
          logs: [],
        },
      },
    };
    await fsp.mkdir(path.dirname(statePath), { recursive: true });
    await fsp.writeFile(statePath, JSON.stringify(legacyState), 'utf8');

    const manager = createHeadlessPluginManager({
      baseDir: path.join(root, 'plugins'),
      store: createFilePluginStore(statePath),
      trustedKeys: [toTrustedKey(pair)],
    });
    const record = manager.get('plugin.legacy')?.record;
    expect(record?.ownerId).toBe(OPERATOR_PRINCIPAL_ID);
    expect(record?.tenantId).toBe('default');
    manager.dispose();

    const externalDir = path.join(root, 'external');
    await fsp.mkdir(externalDir, { recursive: true });
    const externalFile = path.join(externalDir, 'installed.json');
    await fsp.writeFile(
      externalFile,
      JSON.stringify({
        version: 1,
        plugins: {
          'plugin.external': {
            id: 'plugin.external',
            version: '1.0.0',
            sourceType: 'directory',
            sourcePath: '',
            packageDir: path.join(root, 'external-package'),
            digest: 'b'.repeat(64),
            installedAt: 1,
            updatedAt: 1,
          },
        },
      }),
      'utf8',
    );
    const externalStore = createExternalPluginRecordStore(externalDir);
    const externalRecord = externalStore.load().plugins['plugin.external'];
    expect(externalRecord.ownerId).toBe(OPERATOR_PRINCIPAL_ID);
    expect(externalRecord.tenantId).toBe('default');

    externalStore.save(externalStore.load());
    const persisted = JSON.parse(
      await fsp.readFile(externalFile, 'utf8'),
    ) as {
      plugins: Record<string, { ownerId?: string; tenantId?: string }>;
    };
    expect(persisted.plugins['plugin.external'].ownerId).toBe(
      OPERATOR_PRINCIPAL_ID,
    );
  });
});

describe('插件路由归属隔离', () => {
  let root = '';
  let server: http.Server | null = null;
  let port = 0;
  let manager: ReturnType<typeof createHeadlessPluginManager> | null = null;
  const pair = createTestKeyPair();

  /**
   * 写入带签名的插件目录
   * @param id 插件标识
   * @param version 插件版本
   * @returns 插件目录
   */
  const makePlugin = async (id: string, version: string): Promise<string> => {
    const manifest = createManifest({
      id,
      name: id,
      version,
      permissions: ['log'],
      hooks: ['beforeCreate'],
    });
    const directory = await writePluginDirectory(
      path.join(root, 'source', id, version),
      manifest,
    );
    await signPluginDirectory(
      directory,
      { id: String(manifest.id), version: String(manifest.version) },
      pair,
    );
    return directory;
  };

  beforeEach(async () => {
    root = await createTempDir('plugin-owner-routes');
    manager = createHeadlessPluginManager({
      baseDir: path.join(root, 'plugins'),
      store: createMemoryPluginStore(),
      trustedKeys: [toTrustedKey(pair)],
      now: () => 1_700_000_000_000,
    });
    await manager.install(await makePlugin('plugin.alice', '1.0.0'), {
      owner: { id: 'user:alice', tenantId: 'tenant-a' },
    });
    await manager.install(await makePlugin('plugin.bob', '1.0.0'), {
      owner: { id: 'user:bob', tenantId: 'tenant-b' },
    });

    const app = express();
    app.use(express.json({ limit: '100kb' }));
    app.use((req, res, next) => {
      const principal = principals[req.header('x-test-principal') ?? ''];
      if (principal) {
        res.locals.principal = principal;
      }
      next();
    });
    app.use('/api', createPluginsRouter({ plugins: manager }));
    app.use(errorHandler);
    server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server?.listen(0, '127.0.0.1', () => resolve());
    });
    port = (server.address() as AddressInfo).port;
  });

  afterEach(async () => {
    manager?.dispose();
    manager = null;
    await new Promise<void>((resolve) => server?.close(() => resolve()));
    server = null;
    await fsp.rm(root, { recursive: true, force: true });
  });

  /** 构造身份请求头 */
  const headersFor = (key: string): Record<string, string> => ({
    'x-test-principal': key,
  });

  it('列表、详情、卸载、启停与更新按归属隔离', async () => {
    const aliceList = await request(port, '/api/plugins', {
      headers: headersFor('alice'),
    });
    expect(aliceList.status).toBe(200);
    expect(
      (aliceList.body?.plugins as Array<{ manifest: { id: string } }>).map(
        (plugin) => plugin.manifest.id,
      ),
    ).toEqual(['plugin.alice']);

    const bobList = await request(port, '/api/plugins', {
      headers: headersFor('bob'),
    });
    expect(
      (bobList.body?.plugins as Array<{ manifest: { id: string } }>).map(
        (plugin) => plugin.manifest.id,
      ),
    ).toEqual(['plugin.bob']);

    const operatorList = await request(port, '/api/plugins', {
      headers: headersFor('operator'),
    });
    expect((operatorList.body?.plugins as unknown[]).length).toBe(2);
    const adminList = await request(port, '/api/plugins', {
      headers: headersFor('admin'),
    });
    expect((adminList.body?.plugins as unknown[]).length).toBe(2);

    const deniedDetail = await request(port, '/api/plugins/plugin.bob', {
      headers: headersFor('alice'),
    });
    expect(deniedDetail.status).toBe(404);
    expect(readErrorCode(deniedDetail.body)).toBe('PLUGIN_NOT_FOUND');

    const deniedActions = [
      { method: 'POST', route: '/api/plugins/plugin.bob/disable' },
      { method: 'POST', route: '/api/plugins/plugin.bob/enable' },
      { method: 'DELETE', route: '/api/plugins/plugin.bob' },
      {
        method: 'POST',
        route: '/api/plugins/plugin.bob/update',
        body: { sourcePath: await makePlugin('plugin.bob', '1.1.0') },
      },
    ];
    for (const action of deniedActions) {
      const response = await request(port, action.route, {
        method: action.method,
        headers: headersFor('alice'),
        body: action.body,
      });
      expect(response.status).toBe(404);
      expect(readErrorCode(response.body)).toBe('PLUGIN_NOT_FOUND');
    }

    const bobDetail = await request(port, '/api/plugins/plugin.bob', {
      headers: headersFor('bob'),
    });
    expect(bobDetail.status).toBe(200);
    const bobDisabled = await request(port, '/api/plugins/plugin.bob/disable', {
      method: 'POST',
      headers: headersFor('bob'),
    });
    expect(bobDisabled.status).toBe(200);
    const bobEnabled = await request(port, '/api/plugins/plugin.bob/enable', {
      method: 'POST',
      headers: headersFor('bob'),
    });
    expect(bobEnabled.status).toBe(200);
  });

  it('路由安装写入当前身份归属，更新保留原归属', async () => {
    const installed = await request(port, '/api/plugins/install', {
      method: 'POST',
      headers: headersFor('alice'),
      body: {
        sourcePath: await makePlugin('plugin.route.owner', '1.0.0'),
        owner: { id: 'user:bob', tenantId: 'tenant-b' },
      },
    });
    expect(installed.status).toBe(201);
    const record = installed.body?.record as {
      ownerId?: string;
      tenantId?: string;
    };
    expect(record.ownerId).toBe('user:alice');
    expect(record.tenantId).toBe('tenant-a');

    const bobDetail = await request(port, '/api/plugins/plugin.route.owner', {
      headers: headersFor('bob'),
    });
    expect(bobDetail.status).toBe(404);

    const updated = await request(
      port,
      '/api/plugins/plugin.route.owner/update',
      {
        method: 'POST',
        headers: headersFor('alice'),
        body: {
          sourcePath: await makePlugin('plugin.route.owner', '1.1.0'),
          owner: { id: 'user:bob', tenantId: 'tenant-b' },
        },
      },
    );
    expect(updated.status).toBe(200);
    const updatedRecord = updated.body?.record as {
      ownerId?: string;
      tenantId?: string;
    };
    expect(updatedRecord.ownerId).toBe('user:alice');
    expect(updatedRecord.tenantId).toBe('tenant-a');
  });
});
