/**
 * @jest-environment node
 */
/**
 * 扩展清单快照单测：三处扫描共享一次快照、statPath 注册表缓存、清单失效与损坏回退。
 */
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  buildActivationIndex,
  listConfigurationContributions,
  listDeclaredCommands,
  statExtensionPath,
} from '../extInstallService';
import {
  getExtensionSnapshotStats,
  resetExtensionSnapshotCacheForTest,
} from '../extManifestSnapshot';
import {
  getRegistryCacheStats,
  resetRegistryCacheForTest,
  writeRegistry,
  type ExtRegistryEntry,
} from '../extRegistry';
import { extensionVersionDirUnder, registryFileUnder } from '../extInstallPaths';

/** 临时 userData 目录 */
let userDataDir = '';

beforeEach(async () => {
  resetExtensionSnapshotCacheForTest();
  resetRegistryCacheForTest();
  userDataDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ext-snapshot-'));
});

afterEach(async () => {
  await fsp.rm(userDataDir, { recursive: true, force: true });
});

/** 写入一个已安装扩展目录并返回注册表条目 */
async function writeExtension(
  publisher: string,
  name: string,
  manifest: Record<string, unknown>,
): Promise<ExtRegistryEntry> {
  const id = `${publisher}.${name}`;
  const version = '1.0.0';
  const installPath = extensionVersionDirUnder(userDataDir, id, version);
  await fsp.mkdir(installPath, { recursive: true });
  await fsp.writeFile(
    path.join(installPath, 'package.json'),
    JSON.stringify({ name, publisher, version, ...manifest }),
    'utf-8',
  );
  return {
    id,
    version,
    source: 'vsix',
    enabled: true,
    status: 'installed',
    installPath,
    installedAt: Date.now(),
  };
}

/** 批量写入扩展并落注册表 */
async function persistExtensions(entries: ExtRegistryEntry[]): Promise<void> {
  const extensions: Record<string, ExtRegistryEntry> = {};
  for (const entry of entries) {
    extensions[entry.id] = entry;
  }
  await writeRegistry(registryFileUnder(userDataDir), { version: 1, extensions });
}

describe('扩展清单快照', () => {
  it('激活索引/命令/配置三处扫描共享同一份快照', async () => {
    const entry = await writeExtension('demo', 'demo-ext', {
      main: './out/extension.js',
      activationEvents: ['onLanguage:python'],
      contributes: {
        commands: [{ command: 'demo.hello', title: 'Hello' }],
        configuration: { title: 'Demo', properties: { 'demo.enabled': { type: 'boolean' } } },
      },
    });
    await persistExtensions([entry]);
    resetExtensionSnapshotCacheForTest();

    const index = await buildActivationIndex({ userDataDir });
    const commands = await listDeclaredCommands({ userDataDir });
    const configurations = await listConfigurationContributions({ userDataDir });

    expect(index.byLanguage.python).toEqual(['demo.demo-ext']);
    expect(commands).toEqual([{ id: 'demo.hello', title: 'Hello', extensionId: 'demo.demo-ext' }]);
    expect(configurations).toHaveLength(1);
    expect(getExtensionSnapshotStats()).toMatchObject({ builds: 1, hits: 2 });
  });

  it('清单文件变化后快照失效（无需重写注册表）', async () => {
    const entry = await writeExtension('demo', 'demo-ext', {
      main: './out/extension.js',
      activationEvents: ['onLanguage:python'],
      contributes: { commands: [{ command: 'demo.first', title: 'First' }] },
    });
    await persistExtensions([entry]);
    expect((await listDeclaredCommands({ userDataDir }))[0].id).toBe('demo.first');

    await fsp.writeFile(
      path.join(entry.installPath, 'package.json'),
      JSON.stringify({
        name: 'demo-ext',
        publisher: 'demo',
        version: '1.0.0',
        main: './out/extension.js',
        activationEvents: ['onLanguage:rust'],
        contributes: { commands: [{ command: 'demo.second', title: 'Second' }] },
      }),
      'utf-8',
    );

    expect(await listDeclaredCommands({ userDataDir })).toEqual([
      { id: 'demo.second', title: 'Second', extensionId: 'demo.demo-ext' },
    ]);
    expect(getExtensionSnapshotStats().builds).toBe(2);
  });

  it('statPath 反复调用只读取一次注册表', async () => {
    const entries: ExtRegistryEntry[] = [];
    for (let index = 0; index < 50; index += 1) {
      entries.push(
        await writeExtension('demo', `ext-${index}`, {
          main: './out/extension.js',
        }),
      );
    }
    await persistExtensions(entries);
    resetRegistryCacheForTest();

    for (let index = 0; index < 50; index += 1) {
      const info = await statExtensionPath(`demo.ext-${index}`, 'package.json', { userDataDir });
      expect(info.exists).toBe(true);
    }
    expect(getRegistryCacheStats()).toMatchObject({ diskReads: 1 });
  });

  it('50 个扩展三处扫描只构建一次快照', async () => {
    const entries: ExtRegistryEntry[] = [];
    for (let index = 0; index < 50; index += 1) {
      entries.push(
        await writeExtension('demo', `ext-${index}`, {
          main: './out/extension.js',
          contributes: { commands: [{ command: `demo.cmd-${index}`, title: `Cmd ${index}` }] },
        }),
      );
    }
    await persistExtensions(entries);
    resetExtensionSnapshotCacheForTest();

    const commands = await listDeclaredCommands({ userDataDir });
    await buildActivationIndex({ userDataDir });
    await listConfigurationContributions({ userDataDir });

    expect(commands).toHaveLength(50);
    expect(getExtensionSnapshotStats()).toMatchObject({ builds: 1, hits: 2 });
  });

  it('200 个扩展三处扫描只构建一次快照', async () => {
    const entries: ExtRegistryEntry[] = [];
    for (let index = 0; index < 200; index += 1) {
      entries.push(
        await writeExtension('demo', `ext-${index}`, {
          main: './out/extension.js',
          contributes: { commands: [{ command: `demo.cmd-${index}`, title: `Cmd ${index}` }] },
        }),
      );
    }
    await persistExtensions(entries);
    resetExtensionSnapshotCacheForTest();

    const commands = await listDeclaredCommands({ userDataDir });
    await buildActivationIndex({ userDataDir });
    await listConfigurationContributions({ userDataDir });

    expect(commands).toHaveLength(200);
    expect(getExtensionSnapshotStats()).toMatchObject({ builds: 1, hits: 2 });
  });

  it('注册表损坏时回退为空表（不抛错）', async () => {
    await fsp.mkdir(path.dirname(registryFileUnder(userDataDir)), { recursive: true });
    await fsp.writeFile(registryFileUnder(userDataDir), '{ broken json', 'utf-8');
    await expect(listDeclaredCommands({ userDataDir })).resolves.toEqual([]);
    await expect(buildActivationIndex({ userDataDir })).resolves.toEqual({
      startup: [],
      byLanguage: {},
      byCommand: {},
      byEvent: {},
    });
  });
});
