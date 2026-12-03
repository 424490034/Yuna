/**
 * pluginInstall 依赖安装失败回滚测试 — 暂存失败不触碰既有安装。
 */
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';

jest.mock('../../../../nodeServer/server/ideAsync/workspaceRpc', () => ({
  readIdeWorkspaceRoot: () => null,
  readIdeRootForWindow: () => null,
}));

jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
  broadcastToYunaWindows: () => undefined,
  getYunaWindowById: () => null,
}));

// info 依赖安装执行可注入成功/失败
const mockInstallDependencies = jest.fn();

jest.mock('../pluginDependencyInstall', () => ({
  installDeclaredDependencies: (...args: unknown[]) => mockInstallDependencies(...args),
}));

import { clearIdePluginStore, installFromMarketplace, setUserPluginsRoot } from '../PluginManagerService';
import { addLocalDirectoryMarketplace } from '../marketplaceStore';

// info 临时目录集合
const tempDirs: string[] = [];

// info 创建临时目录
async function createTempDir(prefix: string): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

// info 写入插件目录
async function writePluginDir(dir: string, name: string): Promise<void> {
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(
    path.join(dir, 'async.plugin.json'),
    JSON.stringify({ name, version: '1.0.0' }),
    'utf-8',
  );
}

beforeEach(() => {
  clearIdePluginStore();
  mockInstallDependencies.mockReset();
});

afterEach(async () => {
  for (const dir of tempDirs) {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
  tempDirs.length = 0;
});

describe('插件安装依赖失败回滚', () => {
  it('依赖安装失败时保留旧安装并返回失败', async () => {
    const marketRoot = await createTempDir('yuna-dep-mkt-');
    const userRoot = await createTempDir('yuna-dep-user-');
    await writePluginDir(path.join(marketRoot, 'dep-plugin'), 'dep');
    await fs.writeFile(
      path.join(marketRoot, 'marketplace.json'),
      JSON.stringify({
        name: 'dep-mkt',
        plugins: [{ name: 'dep', source: './dep-plugin' }],
      }),
      'utf-8',
    );
    await addLocalDirectoryMarketplace(marketRoot);
    setUserPluginsRoot(userRoot);

    mockInstallDependencies.mockResolvedValue({ installed: false, skipped: true });
    const first = await installFromMarketplace({
      marketplaceName: 'dep-mkt',
      pluginName: 'dep',
      scope: 'user',
      workspaceRoot: null,
    });
    expect(first.ok).toBe(true);

    const installedMarker = path.join(userRoot, 'dep', 'old-marker.txt');
    await fs.writeFile(installedMarker, 'keep-me', 'utf-8');

    mockInstallDependencies.mockRejectedValue(new Error('依赖安装失败'));
    const second = await installFromMarketplace({
      marketplaceName: 'dep-mkt',
      pluginName: 'dep',
      scope: 'user',
      workspaceRoot: null,
    });
    expect(second.ok).toBe(false);
    await expect(fs.readFile(installedMarker, 'utf-8')).resolves.toBe('keep-me');
  });
});
