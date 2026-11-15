import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createDownloadPluginRegistry } from '../../registry';
import type { DownloadPluginInstalledState } from '../externalTypes';
import { createExternalPluginManager } from '../manager';
import { createMemoryDownloadPluginStore } from '../../__tests__/helpers/memoryStore';

/** 创建临时目录 */
const createTempDir = (): Promise<string> =>
  fsp.mkdtemp(path.join(os.tmpdir(), 'yuna-dplugin-'));

/** 写入插件目录 */
const writePlugin = async ({
  root,
  id,
  version,
  host,
}: {
  root: string;
  id: string;
  version: string;
  host: string;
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
          match: { type: 'host', value: host },
          replacement: 'https://mirror.example.net',
        },
      ],
    }),
    'utf8',
  );
  return directory;
};

/** 创建记录存储 */
const createRecordStore = (failOnSave?: number) => {
  let state: DownloadPluginInstalledState = { version: 1, plugins: {} };
  let saves = 0;
  return {
    state: () => state,
    load: (): DownloadPluginInstalledState => structuredClone(state),
    save: (next: DownloadPluginInstalledState): void => {
      saves += 1;
      if (failOnSave === saves) {
        throw new Error('save failed');
      }
      state = structuredClone(next);
    },
  };
};

/** 创建测试注册表 */
const createRegistry = () =>
  createDownloadPluginRegistry({
    store: createMemoryDownloadPluginStore(),
    definitions: [],
    now: () => 1700000000000,
  });

describe('external plugin manager', () => {
  it('安装、重启加载、诊断与卸载', async () => {
    const root = await createTempDir();
    const baseDir = path.join(root, 'data');
    const source = await writePlugin({
      root,
      id: 'example.manager',
      version: '1.0.0',
      host: 'example.com',
    });
    const registry = createRegistry();
    const manager = createExternalPluginManager({
      registry,
      baseDir,
      allowUnsigned: true,
      now: () => 1700000000000,
    });

    const result = await manager.install(source);
    expect(result.plugin.manifest.version).toBe('1.0.0');
    expect(registry.has('example.manager')).toBe(true);
    await fsp.access(path.join(baseDir, 'installed.json'));
    const pluginDataDir = path.join(
      baseDir,
      'data',
      'example.manager',
      'fs',
    );
    await fsp.mkdir(pluginDataDir, { recursive: true });
    await fsp.writeFile(path.join(pluginDataDir, 'cache.bin'), 'x', 'utf8');
    const pluginSecretDir = path.join(
      baseDir,
      'data',
      'example.manager',
      'secrets',
    );
    await fsp.mkdir(pluginSecretDir, { recursive: true });
    await fsp.writeFile(
      path.join(pluginSecretDir, 'secrets.json'),
      '{}',
      'utf8',
    );

    const nextRegistry = createRegistry();
    const nextManager = createExternalPluginManager({
      registry: nextRegistry,
      baseDir,
      allowUnsigned: true,
    });
    const sync = await nextManager.sync();
    expect(sync.loaded).toEqual(['example.manager']);
    const diagnostics = nextManager.getDiagnostics();
    const item = diagnostics.plugins.find(
      (plugin) => plugin.id === 'example.manager',
    );
    expect(item?.digest).toMatch(/^[a-f0-9]{64}$/);
    expect(item?.ruleCount).toBe(1);
    expect(diagnostics.edges.some((edge) => edge.label === 'urlRewrite')).toBe(
      true,
    );

    nextManager.uninstall('example.manager');
    expect(nextRegistry.has('example.manager')).toBe(false);
    expect(nextManager.getDiagnostics().plugins).toHaveLength(0);
    await expect(fsp.access(pluginDataDir)).rejects.toThrow();
    await expect(fsp.access(pluginSecretDir)).rejects.toThrow();
    await fsp.rm(root, { recursive: true, force: true });
  });

  it('拒绝重复标识与低版本更新', async () => {
    const root = await createTempDir();
    const baseDir = path.join(root, 'data');
    const registry = createRegistry();
    const manager = createExternalPluginManager({
      registry,
      baseDir,
      allowUnsigned: true,
    });
    const source = await writePlugin({
      root,
      id: 'example.version',
      version: '1.0.0',
      host: 'example.com',
    });
    await manager.install(source);
    await expect(manager.install(source)).rejects.toThrow('已安装');
    await expect(
      fsp.access(path.join(baseDir, 'data', 'example.version')),
    ).rejects.toThrow();
    const lower = await writePlugin({
      root,
      id: 'example.version',
      version: '0.9.0',
      host: 'example.com',
    });
    await expect(
      manager.update('example.version', lower),
    ).rejects.toThrow('高于已安装版本');
    await fsp.rm(root, { recursive: true, force: true });
  });

  it('更新失败时回滚到旧版本', async () => {
    const root = await createTempDir();
    const baseDir = path.join(root, 'data');
    const registry = createRegistry();
    const store = createRecordStore(2);
    const manager = createExternalPluginManager({
      registry,
      baseDir,
      store,
      allowUnsigned: true,
    });
    const first = await writePlugin({
      root,
      id: 'example.rollback',
      version: '1.0.0',
      host: 'example.com',
    });
    await manager.install(first);
    const second = await writePlugin({
      root,
      id: 'example.rollback',
      version: '1.1.0',
      host: 'example.com',
    });

    await expect(
      manager.update('example.rollback', second),
    ).rejects.toThrow('save failed');
    expect(registry.getManifest('example.rollback')?.version).toBe('1.0.0');
    expect(store.state().plugins['example.rollback'].version).toBe('1.0.0');
    await expect(
      fsp.access(path.join(baseDir, 'packages', 'example.rollback', '1.1.0')),
    ).rejects.toThrow();
    await fsp.rm(root, { recursive: true, force: true });
  });

  it('更新到更高版本并清理旧包目录', async () => {
    const root = await createTempDir();
    const baseDir = path.join(root, 'data');
    const registry = createRegistry();
    const manager = createExternalPluginManager({
      registry,
      baseDir,
      allowUnsigned: true,
    });
    const first = await writePlugin({
      root,
      id: 'example.upgrade',
      version: '1.0.0',
      host: 'example.com',
    });
    await manager.install(first);
    const second = await writePlugin({
      root,
      id: 'example.upgrade',
      version: '1.2.0',
      host: 'example.com',
    });

    const updated = await manager.update('example.upgrade', second);
    expect(updated.plugin.manifest.version).toBe('1.2.0');
    expect(registry.getManifest('example.upgrade')?.version).toBe('1.2.0');
    await expect(
      fsp.access(path.join(baseDir, 'packages', 'example.upgrade', '1.0.0')),
    ).rejects.toThrow();
    await fsp.access(
      path.join(baseDir, 'packages', 'example.upgrade', '1.2.0'),
    );
    await fsp.rm(root, { recursive: true, force: true });
  });

  it('内置插件不允许卸载', async () => {
    const root = await createTempDir();
    const registry = createRegistry();
    registry.register({
      manifest: {
        id: 'builtin.guard',
        name: 'guard',
        version: '1.0.0',
        description: '',
        author: 'test',
        builtin: true,
        enabled: true,
        hooks: ['beforeCreate'],
        permissions: ['log'],
        config: [],
      },
      beforeCreate: () => undefined,
    });
    const manager = createExternalPluginManager({
      registry,
      baseDir: path.join(root, 'data'),
      allowUnsigned: true,
    });
    expect(() => manager.uninstall('builtin.guard')).toThrow('未安装');
    await fsp.rm(root, { recursive: true, force: true });
  });
});
