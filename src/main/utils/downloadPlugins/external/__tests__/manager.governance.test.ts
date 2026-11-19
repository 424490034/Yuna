/**
 * @jest-environment node
 */
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createDownloadPluginRegistry } from '../../registry';
import { createMemoryDownloadPluginStore } from '../../__tests__/helpers/memoryStore';
import { createExternalPluginManager } from '../manager';
import { computePackageDigest } from '../packageDigest';
import { createExternalPluginRecordStore } from '../recordStore';
import { PLUGIN_SIGNATURE_FILE } from '../signature';

/** 创建临时目录 */
const createTempDir = (): Promise<string> =>
  fsp.mkdtemp(path.join(os.tmpdir(), 'yuna-plugin-governance-'));

/** 创建测试注册表 */
const createRegistry = () =>
  createDownloadPluginRegistry({
    store: createMemoryDownloadPluginStore(),
    definitions: [],
    now: () => 1700000000000,
  });

/** 写入插件目录 */
const writePlugin = async ({
  root,
  id,
  version,
  overrides = {},
}: {
  root: string;
  id: string;
  version: string;
  overrides?: Record<string, unknown>;
}): Promise<string> => {
  const directory = path.join(root, `${id}-${version}`);
  await fsp.mkdir(directory, { recursive: true });
  await fsp.writeFile(
    path.join(directory, 'plugin.json'),
    JSON.stringify({
      apiVersion: 2,
      id,
      name: `${id} ${version}`,
      version,
      hooks: ['beforeCreate'],
      permissions: ['log'],
      config: [],
      rules: [
        {
          id: 'mirror',
          type: 'urlRewrite',
          match: { type: 'host', value: 'example.com' },
          replacement: 'https://mirror.example.net',
        },
      ],
      ...overrides,
    }),
    'utf8',
  );
  return directory;
};

describe('external plugin governance', () => {
  let root = '';

  beforeEach(async () => {
    root = await createTempDir();
  });

  afterEach(async () => {
    await fsp.rm(root, { recursive: true, force: true });
  });

  it('未签名插件同步默认拒绝，显式开关允许并留下审计记录', async () => {
    const baseDir = path.join(root, 'data');
    const source = await writePlugin({
      root,
      id: 'example.unsigned',
      version: '1.0.0',
    });
    const installed = await createExternalPluginManager({
      registry: createRegistry(),
      baseDir,
      allowUnsigned: true,
    }).install(source);
    expect(installed.record.signatureStatus).toBe('missing');

    const strictRegistry = createRegistry();
    const strictSync = await createExternalPluginManager({
      registry: strictRegistry,
      baseDir,
    }).sync();
    expect(strictSync.loaded).toEqual([]);
    expect(strictSync.failed[0]?.error).toContain('默认失败关闭');
    expect(strictRegistry.has('example.unsigned')).toBe(false);

    const compatRegistry = createRegistry();
    const compatManager = createExternalPluginManager({
      registry: compatRegistry,
      baseDir,
      allowUnsigned: true,
    });
    const compatSync = await compatManager.sync();
    expect(compatSync.loaded).toEqual(['example.unsigned']);
    const diagnostics = compatManager.getDiagnostics();
    expect(diagnostics.signaturePolicy.allowUnsigned).toBe(true);
    expect(diagnostics.trustRoot.status).toBe('ok');
    const item = diagnostics.plugins.find(
      (plugin) => plugin.id === 'example.unsigned',
    );
    expect(item?.signature).toBe('missing');
    expect(
      item?.recentLogs.some((log) => log.level === 'warn'),
    ).toBe(true);
  });

  it('不兼容 engines 的插件不能安装或更新', async () => {
    const baseDir = path.join(root, 'data');
    const manager = createExternalPluginManager({
      registry: createRegistry(),
      baseDir,
      allowUnsigned: true,
    });
    const incompatible = await writePlugin({
      root,
      id: 'example.engine',
      version: '1.0.0',
      overrides: { engines: { yuna: '^99.0.0' } },
    });
    await expect(manager.install(incompatible)).rejects.toThrow('不兼容');

    const compatible = await writePlugin({
      root,
      id: 'example.engine',
      version: '1.0.0',
      overrides: { engines: { yuna: '>=0.0.0' } },
    });
    await manager.install(compatible);

    const nextIncompatible = await writePlugin({
      root,
      id: 'example.engine',
      version: '1.1.0',
      overrides: { engines: { yuna: '^99.0.0' } },
    });
    await expect(
      manager.update('example.engine', nextIncompatible),
    ).rejects.toThrow('不兼容');
  });

  it('同步时拒绝不兼容 engines 且不注册', async () => {
    const baseDir = path.join(root, 'data');
    const source = await writePlugin({
      root,
      id: 'example.sync-engine',
      version: '1.0.0',
      overrides: { engines: { yuna: '>=0.0.0' } },
    });
    await createExternalPluginManager({
      registry: createRegistry(),
      baseDir,
      allowUnsigned: true,
    }).install(source);

    const packageDir = path.join(
      baseDir,
      'packages',
      'example.sync-engine',
      '1.0.0',
    );
    const manifestPath = path.join(packageDir, 'plugin.json');
    const manifest = JSON.parse(
      await fsp.readFile(manifestPath, 'utf8'),
    ) as Record<string, unknown>;
    manifest.engines = { yuna: '^99.0.0' };
    await fsp.writeFile(manifestPath, JSON.stringify(manifest), 'utf8');

    const digest = await computePackageDigest(packageDir, {
      exclude: [PLUGIN_SIGNATURE_FILE],
    });
    const recordStore = createExternalPluginRecordStore(baseDir);
    const state = recordStore.load();
    state.plugins['example.sync-engine'].digest = digest;
    recordStore.save(state);

    const registry = createRegistry();
    const sync = await createExternalPluginManager({
      registry,
      baseDir,
      allowUnsigned: true,
    }).sync();
    expect(sync.loaded).toEqual([]);
    expect(sync.failed[0]?.error).toContain('不兼容');
    expect(registry.has('example.sync-engine')).toBe(false);
  });

  it('信任面差异包含网络作用域与风险等级', async () => {
    const baseDir = path.join(root, 'data');
    const manager = createExternalPluginManager({
      registry: createRegistry(),
      baseDir,
      allowUnsigned: true,
    });
    const first = await writePlugin({
      root,
      id: 'example.scope',
      version: '1.0.0',
      overrides: {
        permissions: ['log', 'http'],
        hostPermissions: ['https://example.com/api/*'],
      },
    });
    const installed = await manager.install(first);
    expect(installed.record.consentSnapshot?.hostPermissions).toEqual([
      'https://example.com/api/*',
    ]);
    expect(installed.record.consentSnapshot?.hostPermissionRisk).toBe('low');

    const second = await writePlugin({
      root,
      id: 'example.scope',
      version: '1.1.0',
      overrides: {
        permissions: ['log', 'http'],
        hostPermissions: [
          'https://example.com/api/*',
          'https://*.example.com/*',
          '<all_urls>',
        ],
      },
    });
    const preview = await manager.inspectUpdate('example.scope', second);
    expect(preview.diff.hostPermissionsAdded).toEqual([
      '<all_urls>',
      'https://*.example.com/*',
    ]);
    expect(preview.diff.hostPermissionsRemoved).toEqual([]);
    expect(preview.diff.hostPermissionRiskChanged).toEqual({
      from: 'low',
      to: 'high',
    });
    expect(preview.requiresConfirmation).toBe(true);
  });
});
