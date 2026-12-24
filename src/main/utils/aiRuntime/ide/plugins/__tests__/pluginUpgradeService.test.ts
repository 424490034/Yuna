/**
 * pluginUpgradeService 测试 — 市场插件升级预览与真实升级
 *
 * 覆盖：预览与升级共用作用域解析与版本分类、目录未声明版本回落 0.0.0、
 * 真实升级落位后安装元数据版本更新、未安装/指定域未安装错误码。
 */
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';

// info mock 工作区读取（服务层 project 根解析的数据源）
jest.mock('../../../../nodeServer/server/ideAsync/workspaceRpc', () => ({
  readIdeWorkspaceRoot: () => null,
  readIdeRootForWindow: () => null,
}));

// info 隔离窗口广播模块（依赖 electron 运行时）
jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
  broadcastToYunaWindows: () => undefined,
  getYunaWindowById: () => null,
}));

import {
  clearIdePluginStore,
  installFromMarketplace,
  previewPluginUpgrade,
  setPluginEnabled,
  setUserPluginsRoot,
  upgradeMarketplacePlugin,
} from '../PluginManagerService';
import { addLocalDirectoryMarketplace } from '../marketplaceStore';
import { bumpPluginDiscoveryVersion } from '../pluginDiscoveryVersion';

/** 临时目录集合（afterEach 统一清理） */
const tempDirs: string[] = [];

/** 创建临时目录并登记清理 */
async function createTempDir(prefix: string): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

/** 写入插件清单 */
async function writePluginManifest(dir: string, name: string, version: string | null): Promise<void> {
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(
    path.join(dir, 'async.plugin.json'),
    JSON.stringify({ name, ...(version ? { version } : {}), description: '升级测试插件' }),
    'utf-8',
  );
  await fs.mkdir(path.join(dir, 'skills', 'demo'), { recursive: true });
  await fs.writeFile(path.join(dir, 'skills', 'demo', 'SKILL.md'), '# demo', 'utf-8');
}

/** 创建本地市场目录（含 marketplace.json 与插件源） */
async function createMarketplace(pluginVersion: string | null): Promise<string> {
  const root = await createTempDir('yuna-upgrade-mkt-');
  await writePluginManifest(path.join(root, 'demo-plugin'), 'demo', pluginVersion);
  await fs.writeFile(
    path.join(root, 'marketplace.json'),
    JSON.stringify({
      name: 'upgrade-mkt',
      plugins: [
        {
          name: 'demo',
          description: '升级测试插件',
          ...(pluginVersion ? { version: pluginVersion } : {}),
          source: './demo-plugin',
          skills: ['./skills'],
        },
      ],
    }),
    'utf-8',
  );
  await addLocalDirectoryMarketplace(root);
  return root;
}

/** 读取安装元数据 */
async function readMeta(installDir: string): Promise<Record<string, unknown>> {
  const raw = await fs.readFile(path.join(installDir, '.yuna-plugin.json'), 'utf-8');
  return JSON.parse(raw) as Record<string, unknown>;
}

beforeEach(() => {
  clearIdePluginStore();
});

afterEach(async () => {
  for (const dir of tempDirs) {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
  tempDirs.length = 0;
});

describe('previewPluginUpgrade 升级预览', () => {
  it('按已安装版本与市场目录版本给出升级行', async () => {
    const userRoot = await createTempDir('yuna-upgrade-user-');
    const marketRoot = await createMarketplace('2.0.0');
    setUserPluginsRoot(userRoot);
    const installed = await installFromMarketplace({
      marketplaceName: 'upgrade-mkt',
      pluginName: 'demo',
      scope: 'user',
      workspaceRoot: null,
    });
    expect(installed.ok).toBe(true);
    // info 模拟旧版本安装：改写安装元数据版本
    await fs.writeFile(
      path.join(installed.installDir ?? '', '.yuna-plugin.json'),
      JSON.stringify({ pluginName: 'demo', marketplaceName: 'upgrade-mkt', version: '1.0.0' }),
      'utf-8',
    );
    bumpPluginDiscoveryVersion();

    const preview = await previewPluginUpgrade({
      marketplaceName: 'upgrade-mkt',
      pluginName: 'demo',
      scope: 'user',
    });
    expect(preview).toEqual({
      ok: true,
      rows: [{ scope: 'user', from: '1.0.0', to: '2.0.0', change: 'upgrade', reason: 'upgrade' }],
    });
    // info 预览不得改动安装目录
    await expect(readMeta(installed.installDir ?? '')).resolves.toMatchObject({ version: '1.0.0' });
    expect(marketRoot).toContain('yuna-upgrade-mkt-');
  });

  it('目录未声明版本时安装与预览都回落 0.0.0', async () => {
    const userRoot = await createTempDir('yuna-upgrade-user-');
    await createMarketplace(null);
    setUserPluginsRoot(userRoot);
    await installFromMarketplace({
      marketplaceName: 'upgrade-mkt',
      pluginName: 'demo',
      scope: 'user',
      workspaceRoot: null,
    });

    const preview = await previewPluginUpgrade({
      marketplaceName: 'upgrade-mkt',
      pluginName: 'demo',
      scope: 'user',
    });
    expect(preview).toEqual({
      ok: true,
      rows: [{ scope: 'user', from: '0.0.0', to: '0.0.0', change: 'reinstall', reason: 'reinstall' }],
    });
  });

  it('目录源缺失时预览与升级共用判定并保持安装目录不变', async () => {
    const userRoot = await createTempDir('yuna-upgrade-user-');
    const marketRoot = await createMarketplace('2.0.0');
    setUserPluginsRoot(userRoot);
    const installed = await installFromMarketplace({
      marketplaceName: 'upgrade-mkt',
      pluginName: 'demo',
      scope: 'user',
      workspaceRoot: null,
    });
    expect(installed.ok).toBe(true);
    const installDir = installed.installDir ?? '';
    const before = await readMeta(installDir);
    // info 目录源被移除：预览与真实升级都应报同样的缺失错误
    await fs.rm(path.join(marketRoot, 'demo-plugin'), { recursive: true, force: true });

    const preview = await previewPluginUpgrade({
      marketplaceName: 'upgrade-mkt',
      pluginName: 'demo',
      scope: 'user',
    });
    expect(preview.ok).toBe(false);
    if (!preview.ok) {
      expect(preview.error).toMatch(/does not exist/i);
    }
    const upgraded = await upgradeMarketplacePlugin({
      marketplaceName: 'upgrade-mkt',
      pluginName: 'demo',
      scope: 'user',
      workspaceRoot: null,
    });
    expect(upgraded.ok).toBe(false);
    await expect(readMeta(installDir)).resolves.toEqual(before);
  });

  it('未安装与指定域未安装返回错误码', async () => {
    const userRoot = await createTempDir('yuna-upgrade-user-');
    await createMarketplace('1.0.0');
    setUserPluginsRoot(userRoot);

    await expect(
      previewPluginUpgrade({ marketplaceName: 'upgrade-mkt', pluginName: 'demo', scope: 'user' }),
    ).resolves.toEqual({ ok: false, error: 'plugin-not-installed' });

    await installFromMarketplace({
      marketplaceName: 'upgrade-mkt',
      pluginName: 'demo',
      scope: 'user',
      workspaceRoot: null,
    });
    await expect(
      previewPluginUpgrade({ marketplaceName: 'upgrade-mkt', pluginName: 'demo', scope: 'project' }),
    ).resolves.toEqual({ ok: false, error: 'scope-not-installed' });
  });

  it('目录版本低于已安装版本时回传降级原因', async () => {
    const userRoot = await createTempDir('yuna-upgrade-user-');
    await createMarketplace('1.0.0');
    setUserPluginsRoot(userRoot);
    const installed = await installFromMarketplace({
      marketplaceName: 'upgrade-mkt',
      pluginName: 'demo',
      scope: 'user',
      workspaceRoot: null,
    });
    expect(installed.ok).toBe(true);
    // info 模拟已安装更高版本：降级应由预览原因显式标记
    await fs.writeFile(
      path.join(installed.installDir ?? '', '.yuna-plugin.json'),
      JSON.stringify({ pluginName: 'demo', marketplaceName: 'upgrade-mkt', version: '2.0.0' }),
      'utf-8',
    );
    bumpPluginDiscoveryVersion();

    const preview = await previewPluginUpgrade({
      marketplaceName: 'upgrade-mkt',
      pluginName: 'demo',
      scope: 'user',
    });
    expect(preview).toEqual({
      ok: true,
      rows: [{ scope: 'user', from: '2.0.0', to: '1.0.0', change: 'downgrade', reason: 'downgrade' }],
    });
  });

  it('非语义化版本保留 upgrade 变更但原因标记为非法版本', async () => {
    const userRoot = await createTempDir('yuna-upgrade-user-');
    await createMarketplace('2.0.0');
    setUserPluginsRoot(userRoot);
    const installed = await installFromMarketplace({
      marketplaceName: 'upgrade-mkt',
      pluginName: 'demo',
      scope: 'user',
      workspaceRoot: null,
    });
    expect(installed.ok).toBe(true);
    await fs.writeFile(
      path.join(installed.installDir ?? '', '.yuna-plugin.json'),
      JSON.stringify({ pluginName: 'demo', marketplaceName: 'upgrade-mkt', version: 'latest' }),
      'utf-8',
    );
    bumpPluginDiscoveryVersion();

    const preview = await previewPluginUpgrade({
      marketplaceName: 'upgrade-mkt',
      pluginName: 'demo',
      scope: 'user',
    });
    expect(preview).toEqual({
      ok: true,
      rows: [{ scope: 'user', from: 'latest', to: '2.0.0', change: 'upgrade', reason: 'invalid-version' }],
    });
  });
});

describe('upgradeMarketplacePlugin 真实升级', () => {
  it('重装覆盖目录并更新安装元数据版本', async () => {
    const userRoot = await createTempDir('yuna-upgrade-user-');
    await createMarketplace('2.0.0');
    setUserPluginsRoot(userRoot);
    const installed = await installFromMarketplace({
      marketplaceName: 'upgrade-mkt',
      pluginName: 'demo',
      scope: 'user',
      workspaceRoot: null,
    });

    const upgraded = await upgradeMarketplacePlugin({
      marketplaceName: 'upgrade-mkt',
      pluginName: 'demo',
      scope: 'user',
      workspaceRoot: null,
    });
    expect(upgraded.ok).toBe(true);
    expect(upgraded.installDir).toBe(installed.installDir);
    await expect(readMeta(upgraded.installDir ?? '')).resolves.toMatchObject({ version: '2.0.0' });
  });

  it('清单版本优先于条目版本，预览目标与真实安装一致', async () => {
    const userRoot = await createTempDir('yuna-upgrade-user-');
    const marketRoot = await createTempDir('yuna-upgrade-mkt-');
    await writePluginManifest(path.join(marketRoot, 'demo-plugin'), 'demo', '2.0.0');
    await fs.writeFile(
      path.join(marketRoot, 'marketplace.json'),
      JSON.stringify({
        name: 'upgrade-mkt',
        plugins: [{ name: 'demo', source: './demo-plugin', version: '1.0.0' }],
      }),
      'utf-8',
    );
    await addLocalDirectoryMarketplace(marketRoot);
    setUserPluginsRoot(userRoot);
    const installed = await installFromMarketplace({
      marketplaceName: 'upgrade-mkt',
      pluginName: 'demo',
      scope: 'user',
      workspaceRoot: null,
    });
    expect(installed.ok).toBe(true);
    await fs.writeFile(
      path.join(installed.installDir ?? '', '.yuna-plugin.json'),
      JSON.stringify({ pluginName: 'demo', marketplaceName: 'upgrade-mkt', version: '1.0.0' }),
      'utf-8',
    );
    bumpPluginDiscoveryVersion();

    const preview = await previewPluginUpgrade({
      marketplaceName: 'upgrade-mkt',
      pluginName: 'demo',
      scope: 'user',
    });
    expect(preview).toEqual({
      ok: true,
      rows: [{ scope: 'user', from: '1.0.0', to: '2.0.0', change: 'upgrade', reason: 'upgrade' }],
    });

    const upgraded = await upgradeMarketplacePlugin({
      marketplaceName: 'upgrade-mkt',
      pluginName: 'demo',
      scope: 'user',
      workspaceRoot: null,
    });
    expect(upgraded.ok).toBe(true);
    await expect(readMeta(upgraded.installDir ?? '')).resolves.toMatchObject({ version: '2.0.0' });
  });

  it('升级保留停用状态', async () => {
    const userRoot = await createTempDir('yuna-upgrade-user-');
    await createMarketplace('2.0.0');
    setUserPluginsRoot(userRoot);
    const installed = await installFromMarketplace({
      marketplaceName: 'upgrade-mkt',
      pluginName: 'demo',
      scope: 'user',
      workspaceRoot: null,
    });
    expect(installed.ok).toBe(true);
    const installDir = installed.installDir ?? '';
    expect((await setPluginEnabled(installDir, false)).ok).toBe(true);

    const upgraded = await upgradeMarketplacePlugin({
      marketplaceName: 'upgrade-mkt',
      pluginName: 'demo',
      scope: 'user',
      workspaceRoot: null,
    });
    expect(upgraded.ok).toBe(true);
    await expect(readMeta(installDir)).resolves.toMatchObject({ version: '2.0.0', disabled: true });
  });
});
