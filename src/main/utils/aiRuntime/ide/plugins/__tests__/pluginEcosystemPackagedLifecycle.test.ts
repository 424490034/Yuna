/**
 * @jest-environment node
 */
// info PL9 真实市场包全生命周期：本地打包 → 安装 → 贡献 → 检查更新 → 自动升级 → 禁用/启用 → 卸载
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
  buildPluginRuntimeState,
  clearIdePluginStore,
  installFromMarketplace,
  listMarketplaceUpdates,
  runMarketplaceUpdates,
  setPluginEnabled,
  setUserPluginsRoot,
  uninstallPlugin,
} from '../PluginManagerService';
import { addLocalDirectoryMarketplace } from '../marketplaceStore';
import { invalidatePluginRuntimeCache } from '../pluginRuntimeService';
import { readYunaPluginInstallMetaSync } from '../pluginFs';

/** 临时目录集合 */
const tempDirs: string[] = [];

/** 创建并登记临时目录 */
async function createTempDir(prefix: string): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

/** 写插件包（技能内容带版本便于断言） */
async function writePackage(dir: string, version: string): Promise<void> {
  await fs.mkdir(path.join(dir, 'skills', 'demo'), { recursive: true });
  await fs.writeFile(
    path.join(dir, 'plugin.json'),
    JSON.stringify({ name: 'demo', version, description: '打包产出的市场插件', skills: ['skills'] }),
    'utf8',
  );
  await fs.writeFile(path.join(dir, 'skills', 'demo', 'SKILL.md'), `# demo ${version}`, 'utf8');
}

/** 写市场清单 */
async function writeMarketplace(root: string, version: string): Promise<void> {
  await fs.writeFile(
    path.join(root, 'marketplace.json'),
    JSON.stringify({ name: 'packaged-market', plugins: [{ name: 'demo', source: './demo', version }] }),
    'utf8',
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

describe('市场包全生命周期', () => {
  test('打包安装 → 自动检查更新与升级 → 禁用/启用 → 卸载', async () => {
    const userRoot = await createTempDir('yuna-pkg-user-');
    const marketRoot = await createTempDir('yuna-pkg-market-');
    setUserPluginsRoot(userRoot);
    // info 模拟本地打包产物：插件目录 + 市场清单一起发布
    await writePackage(path.join(marketRoot, 'demo'), '1.0.0');
    await writeMarketplace(marketRoot, '1.0.0');
    await addLocalDirectoryMarketplace(marketRoot);

    const installed = await installFromMarketplace({
      marketplaceName: 'packaged-market',
      pluginName: 'demo',
      scope: 'user',
      workspaceRoot: null,
    });
    expect(installed.ok).toBe(true);
    const installDir = installed.installDir ?? '';
    expect(readYunaPluginInstallMetaSync(installDir)).toMatchObject({
      pluginName: 'demo',
      marketplaceName: 'packaged-market',
      version: '1.0.0',
    });

    invalidatePluginRuntimeCache();
    const runtime = await buildPluginRuntimeState(null);
    expect(runtime.plugins[0]?.skills.map((skill) => skill.slug)).toContain('demo');

    // info 发布 2.0.0：真实走检查更新与自动升级服务
    await writePackage(path.join(marketRoot, 'demo'), '2.0.0');
    await writeMarketplace(marketRoot, '2.0.0');
    await addLocalDirectoryMarketplace(marketRoot);
    const updates = await listMarketplaceUpdates();
    expect(updates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ marketplaceName: 'packaged-market', pluginName: 'demo', to: '2.0.0' }),
      ]),
    );
    const auto = await runMarketplaceUpdates({ mode: 'auto', workspaceRoot: null });
    expect(auto.upgraded.length).toBeGreaterThanOrEqual(1);
    expect(auto.failed).toHaveLength(0);
    expect(readYunaPluginInstallMetaSync(installDir)?.version).toBe('2.0.0');
    expect(await fs.readFile(path.join(installDir, 'skills', 'demo', 'SKILL.md'), 'utf8')).toContain('2.0.0');

    // info 禁用 → 无贡献；重新启用 → 恢复
    await expect(setPluginEnabled(installDir, false)).resolves.toEqual({ ok: true });
    invalidatePluginRuntimeCache();
    expect((await buildPluginRuntimeState(null)).plugins).toHaveLength(0);
    await expect(setPluginEnabled(installDir, true)).resolves.toEqual({ ok: true });
    invalidatePluginRuntimeCache();
    expect((await buildPluginRuntimeState(null)).plugins).toHaveLength(1);

    // info 卸载 → 目录删除、运行态清空
    await expect(uninstallPlugin(installDir)).resolves.toMatchObject({ ok: true });
    await expect(fs.stat(installDir)).rejects.toBeTruthy();
    invalidatePluginRuntimeCache();
    expect((await buildPluginRuntimeState(null)).plugins).toHaveLength(0);
  });
});
