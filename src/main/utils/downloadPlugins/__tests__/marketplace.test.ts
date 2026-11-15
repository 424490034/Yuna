/**
 * @jest-environment node
 */
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { parseExternalManifest } from '../external/manifestValidator';
import { isInside } from '../external/paths';
import {
  resolveOfficialPluginRoot,
  scanDownloadPluginMarketplace,
} from '../marketplace';
import { createDownloadPluginRegistry } from '../registry';
import type { DownloadPluginRegistry } from '../registryTypes';
import { createMemoryDownloadPluginStore } from './helpers/memoryStore';

/** 创建合法清单 */
const createManifest = (
  overrides: Record<string, unknown> = {},
): Record<string, unknown> => ({
  apiVersion: 2,
  id: 'yuna.market-test',
  name: '市场测试插件',
  version: '1.0.0',
  description: '测试官方插件市场',
  author: 'Yuna',
  hooks: ['beforeCreate'],
  permissions: [],
  config: [],
  rules: [
    {
      id: 'market-rule',
      type: 'filenameTemplate',
      match: { type: 'host', value: 'example.com' },
      template: '{name}-{date}.{ext}',
    },
  ],
  ...overrides,
});

/** 写入插件目录 */
const writePluginPackage = async ({
  root,
  directory,
  manifest,
}: {
  root: string;
  directory: string;
  manifest: Record<string, unknown>;
}): Promise<string> => {
  const packagePath = path.join(root, directory);
  await fsp.mkdir(packagePath, { recursive: true });
  await fsp.writeFile(
    path.join(packagePath, 'plugin.json'),
    JSON.stringify(manifest),
    'utf8',
  );
  return packagePath;
};

/** 创建插件注册表 */
const createRegistry = (
  installedManifest?: Record<string, unknown>,
): DownloadPluginRegistry => {
  const registry = createDownloadPluginRegistry({
    store: createMemoryDownloadPluginStore(),
    definitions: [],
    now: () => 1700000000000,
  });
  if (installedManifest) {
    registry.register({
      manifest: parseExternalManifest(installedManifest),
    });
  }
  return registry;
};

describe('download plugin marketplace', () => {
  let tempRoot = '';

  beforeEach(async () => {
    tempRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'yuna-market-'));
  });

  afterEach(async () => {
    await fsp.rm(tempRoot, { recursive: true, force: true });
  });

  it('扫描合法官方插件并跳过非法清单', async () => {
    const validPath = await writePluginPackage({
      root: tempRoot,
      directory: 'valid-plugin',
      manifest: createManifest(),
    });
    await writePluginPackage({
      root: tempRoot,
      directory: 'bad-json',
      manifest: createManifest(),
    });
    await fsp.writeFile(
      path.join(tempRoot, 'bad-json', 'plugin.json'),
      '{ not json',
      'utf8',
    );
    await writePluginPackage({
      root: tempRoot,
      directory: 'bad-manifest',
      manifest: createManifest({ id: '../evil' }),
    });

    const result = await scanDownloadPluginMarketplace({
      officialRoot: tempRoot,
    });

    expect(result.items).toHaveLength(1);
    expect(result.warnings).toHaveLength(2);
    expect(result.items[0]).toMatchObject({
      id: 'yuna.market-test',
      name: '市场测试插件',
      version: '1.0.0',
      author: 'Yuna',
      packagePath: validPath,
      tags: ['beforeCreate'],
      builtinInstalled: false,
      updateAvailable: false,
    });
    expect(path.isAbsolute(result.items[0].packagePath)).toBe(true);
    expect(isInside(tempRoot, result.items[0].packagePath)).toBe(true);
  });

  it('扫描随包官方插件目录并解析 GitHub 日期插件', async () => {
    const officialRoot = resolveOfficialPluginRoot();
    const result = await scanDownloadPluginMarketplace({ officialRoot });
    const item = result.items.find(
      (candidate) => candidate.id === 'yuna.github-date-tag',
    );

    expect(item).toBeDefined();
    expect(item?.version).toBe('1.0.0');
    expect(item?.packagePath).toBe(
      path.join(officialRoot, 'github-date-tag'),
    );
    expect(item?.tags).toEqual(['beforeCreate']);
  });

  it('路径安全：跳过符号链接且所有包路径位于官方根目录内', async () => {
    await writePluginPackage({
      root: tempRoot,
      directory: 'local-plugin',
      manifest: createManifest({ id: 'yuna.local-plugin' }),
    });
    const outsideRoot = await fsp.mkdtemp(
      path.join(os.tmpdir(), 'yuna-outside-'),
    );
    await writePluginPackage({
      root: outsideRoot,
      directory: 'outside-plugin',
      manifest: createManifest({ id: 'yuna.outside-plugin' }),
    });
    let linked = false;
    try {
      await fsp.symlink(
        path.join(outsideRoot, 'outside-plugin'),
        path.join(tempRoot, 'linked-plugin'),
        'junction',
      );
      linked = true;
    } catch {
      linked = false;
    }

    const result = await scanDownloadPluginMarketplace({
      officialRoot: tempRoot,
    });

    expect(
      result.items.every(
        (item) =>
          path.isAbsolute(item.packagePath) &&
          isInside(tempRoot, item.packagePath),
      ),
    ).toBe(true);
    if (linked) {
      expect(
        result.items.some((item) => item.id === 'yuna.outside-plugin'),
      ).toBe(false);
    }
    await fsp.rm(outsideRoot, { recursive: true, force: true });
  });

  it('对比注册表计算已安装与可更新状态', async () => {
    await writePluginPackage({
      root: tempRoot,
      directory: 'installed-plugin',
      manifest: createManifest({
        id: 'yuna.installed-test',
        version: '1.2.0',
      }),
    });

    const fresh = await scanDownloadPluginMarketplace({
      officialRoot: tempRoot,
      registry: createRegistry(),
    });
    expect(fresh.items[0].builtinInstalled).toBe(false);
    expect(fresh.items[0].installedVersion).toBeUndefined();
    expect(fresh.items[0].updateAvailable).toBe(false);

    const outdated = await scanDownloadPluginMarketplace({
      officialRoot: tempRoot,
      registry: createRegistry(
        createManifest({ id: 'yuna.installed-test', version: '1.0.0' }),
      ),
    });
    expect(outdated.items[0].builtinInstalled).toBe(true);
    expect(outdated.items[0].installedVersion).toBe('1.0.0');
    expect(outdated.items[0].updateAvailable).toBe(true);

    const current = await scanDownloadPluginMarketplace({
      officialRoot: tempRoot,
      registry: createRegistry(
        createManifest({ id: 'yuna.installed-test', version: '1.2.0' }),
      ),
    });
    expect(current.items[0].builtinInstalled).toBe(true);
    expect(current.items[0].installedVersion).toBe('1.2.0');
    expect(current.items[0].updateAvailable).toBe(false);
  });

  it('官方目录不存在时返回警告而不抛出整体错误', async () => {
    const result = await scanDownloadPluginMarketplace({
      officialRoot: path.join(tempRoot, 'missing'),
    });
    expect(result.items).toEqual([]);
    expect(result.warnings).toHaveLength(1);
  });
});
