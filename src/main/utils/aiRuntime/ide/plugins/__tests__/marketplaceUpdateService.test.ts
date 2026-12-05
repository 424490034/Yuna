/**
 * @jest-environment node
 */
// info 市场自动更新服务接线：更新探测 → notify 只报告 → auto 真实升级 → 模式持久化
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

jest.mock('../../../../nodeServer/server/ideAsync/workspaceRpc', () => ({
  readIdeWorkspaceRoot: () => null,
  readIdeRootForWindow: () => null,
}));

jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
  broadcastToYunaWindows: () => undefined,
  getYunaWindowById: () => null,
}));

import {
  clearIdePluginStore,
  getMarketplaceAutoUpdateMode,
  installFromMarketplace,
  listMarketplaceUpdates,
  runMarketplaceUpdates,
  setMarketplaceAutoUpdateMode,
  setUserPluginsRoot,
} from '../PluginManagerService';
import { addLocalDirectoryMarketplace } from '../marketplaceStore';
import { invalidatePluginRuntimeCache } from '../pluginRuntimeService';
import { readYunaPluginInstallMetaSync } from '../pluginFs';

// info 用例临时目录集合
const tempDirs: string[] = [];

/** 创建并登记临时目录 */
async function createTempDir(prefix: string): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

/** 写插件目录清单 */
async function writePluginDir(dir: string, name: string, version: string): Promise<void> {
  await fs.mkdir(path.join(dir, 'skills', 'demo'), { recursive: true });
  await fs.writeFile(path.join(dir, 'plugin.json'), JSON.stringify({ name, version, skills: ['skills'] }), 'utf-8');
  await fs.writeFile(path.join(dir, 'skills', 'demo', 'SKILL.md'), `# ${name} ${version}`, 'utf-8');
}

/** 写市场清单并登记 */
async function registerMarketplace(root: string, version: string): Promise<void> {
  await writePluginDir(path.join(root, 'demo'), 'demo', version);
  await fs.writeFile(
    path.join(root, 'marketplace.json'),
    JSON.stringify({ name: 'auto-market', plugins: [{ name: 'demo', source: './demo' }] }),
    'utf-8',
  );
  await addLocalDirectoryMarketplace(root);
}

/** 改写市场目录版本声明（null 表示清单与条目都不声明版本） */
async function rewriteCatalogVersion(root: string, version: string | null): Promise<void> {
  await fs.writeFile(
    path.join(root, 'demo', 'plugin.json'),
    JSON.stringify({ name: 'demo', ...(version ? { version } : {}), skills: ['skills'] }),
    'utf-8',
  );
  await fs.writeFile(
    path.join(root, 'marketplace.json'),
    JSON.stringify({
      name: 'auto-market',
      plugins: [{ name: 'demo', source: './demo', ...(version ? { version } : {}) }],
    }),
    'utf-8',
  );
}

beforeEach(() => {
  clearIdePluginStore();
  invalidatePluginRuntimeCache();
});

afterEach(async () => {
  for (const dir of tempDirs) {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
  tempDirs.length = 0;
});

describe('市场自动更新服务', () => {
  test('默认 notify 模式，可切换 off/auto 并持久化', () => {
    expect(getMarketplaceAutoUpdateMode()).toBe('notify');
    setMarketplaceAutoUpdateMode('off');
    expect(getMarketplaceAutoUpdateMode()).toBe('off');
    setMarketplaceAutoUpdateMode('auto');
    expect(getMarketplaceAutoUpdateMode()).toBe('auto');
  });

  test('探测到目录更高版本后 notify 只报告不升级', async () => {
    const userRoot = await createTempDir('yuna-auto-user-');
    const marketRoot = await createTempDir('yuna-auto-mkt-');
    setUserPluginsRoot(userRoot);
    await registerMarketplace(marketRoot, '1.0.0');
    const installed = await installFromMarketplace({
      marketplaceName: 'auto-market',
      pluginName: 'demo',
      scope: 'user',
      workspaceRoot: null,
    });
    expect(installed.ok).toBe(true);

    await registerMarketplace(marketRoot, '2.0.0');
    const rows = await listMarketplaceUpdates();
    expect(rows).toEqual([
      { marketplaceName: 'auto-market', pluginName: 'demo', scope: 'user', from: '1.0.0', to: '2.0.0' },
    ]);

    const notify = await runMarketplaceUpdates({ mode: 'notify' });
    expect(notify.updates).toHaveLength(1);
    expect(notify.upgraded).toHaveLength(0);
    expect(readYunaPluginInstallMetaSync(installed.installDir ?? '')?.version).toBe('1.0.0');
  });

  test('auto 模式真实升级到目录版本', async () => {
    const userRoot = await createTempDir('yuna-auto-user-');
    const marketRoot = await createTempDir('yuna-auto-mkt-');
    setUserPluginsRoot(userRoot);
    await registerMarketplace(marketRoot, '1.0.0');
    const installed = await installFromMarketplace({
      marketplaceName: 'auto-market',
      pluginName: 'demo',
      scope: 'user',
      workspaceRoot: null,
    });
    await registerMarketplace(marketRoot, '2.0.0');

    const auto = await runMarketplaceUpdates({ mode: 'auto' });
    expect(auto.upgraded).toHaveLength(1);
    expect(auto.failed).toHaveLength(0);
    expect(readYunaPluginInstallMetaSync(installed.installDir ?? '')?.version).toBe('2.0.0');
    expect(await listMarketplaceUpdates()).toEqual([]);
  });

  test('off 模式不刷新市场也不升级', async () => {
    const userRoot = await createTempDir('yuna-auto-user-');
    const marketRoot = await createTempDir('yuna-auto-mkt-');
    setUserPluginsRoot(userRoot);
    await registerMarketplace(marketRoot, '1.0.0');
    await installFromMarketplace({
      marketplaceName: 'auto-market',
      pluginName: 'demo',
      scope: 'user',
      workspaceRoot: null,
    });
    await registerMarketplace(marketRoot, '2.0.0');
    setMarketplaceAutoUpdateMode('off');

    const result = await runMarketplaceUpdates();
    expect(result).toMatchObject({ mode: 'off', skipped: 'disabled', updates: [], upgraded: [] });
  });

  test('目录未声明版本时不进入更新列表，auto 也不回落到 0.0.0 升级', async () => {
    const userRoot = await createTempDir('yuna-auto-user-');
    const marketRoot = await createTempDir('yuna-auto-mkt-');
    setUserPluginsRoot(userRoot);
    await registerMarketplace(marketRoot, '1.0.0');
    const installed = await installFromMarketplace({
      marketplaceName: 'auto-market',
      pluginName: 'demo',
      scope: 'user',
      workspaceRoot: null,
    });
    await rewriteCatalogVersion(marketRoot, null);

    expect(await listMarketplaceUpdates()).toEqual([]);
    const auto = await runMarketplaceUpdates({ mode: 'auto' });
    expect(auto.upgraded).toEqual([]);
    expect(readYunaPluginInstallMetaSync(installed.installDir ?? '')?.version).toBe('1.0.0');
  });

  test('目录版本低于当前版本时不降级', async () => {
    const userRoot = await createTempDir('yuna-auto-user-');
    const marketRoot = await createTempDir('yuna-auto-mkt-');
    setUserPluginsRoot(userRoot);
    await registerMarketplace(marketRoot, '2.0.0');
    const installed = await installFromMarketplace({
      marketplaceName: 'auto-market',
      pluginName: 'demo',
      scope: 'user',
      workspaceRoot: null,
    });
    await rewriteCatalogVersion(marketRoot, '1.0.0');

    expect(await listMarketplaceUpdates()).toEqual([]);
    const auto = await runMarketplaceUpdates({ mode: 'auto' });
    expect(auto.upgraded).toEqual([]);
    expect(readYunaPluginInstallMetaSync(installed.installDir ?? '')?.version).toBe('2.0.0');
  });

  test('目录版本相同与非法语义化版本都不升级', async () => {
    const userRoot = await createTempDir('yuna-auto-user-');
    const marketRoot = await createTempDir('yuna-auto-mkt-');
    setUserPluginsRoot(userRoot);
    await registerMarketplace(marketRoot, '1.0.0');
    const installed = await installFromMarketplace({
      marketplaceName: 'auto-market',
      pluginName: 'demo',
      scope: 'user',
      workspaceRoot: null,
    });

    await rewriteCatalogVersion(marketRoot, '1.0.0');
    expect(await listMarketplaceUpdates()).toEqual([]);

    await rewriteCatalogVersion(marketRoot, 'latest');
    expect(await listMarketplaceUpdates()).toEqual([]);
    const auto = await runMarketplaceUpdates({ mode: 'auto' });
    expect(auto.upgraded).toEqual([]);
    expect(readYunaPluginInstallMetaSync(installed.installDir ?? '')?.version).toBe('1.0.0');
  });
});
