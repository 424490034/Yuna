/**
 * pluginInstallSources 测试 — 市场清单字符串源（`./` / 裸名 pluginRoot）端到端安装。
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

import { clearIdePluginStore, installFromMarketplace, setUserPluginsRoot } from '../PluginManagerService';
import { addLocalDirectoryMarketplace } from '../marketplaceStore';

/** 临时目录集合（afterEach 统一清理） */
const tempDirs: string[] = [];

/** 创建临时目录并登记清理 */
async function createTempDir(prefix: string): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

/** 写入可识别的插件目录 */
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
});

afterEach(async () => {
  for (const dir of tempDirs) {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
  tempDirs.length = 0;
});

describe('市场清单字符串源安装', () => {
  it('裸名按 metadata.pluginRoot 解析，./ 按市场内容根解析', async () => {
    const marketRoot = await createTempDir('yuna-src-mkt-');
    const userRoot = await createTempDir('yuna-src-user-');
    await writePluginDir(path.join(marketRoot, 'plugins', 'bare-plugin'), 'bare');
    await writePluginDir(path.join(marketRoot, 'root-plugin'), 'dot');
    await fs.writeFile(
      path.join(marketRoot, 'marketplace.json'),
      JSON.stringify({
        name: 'src-mkt',
        metadata: { pluginRoot: 'plugins' },
        plugins: [
          { name: 'bare', source: 'bare-plugin' },
          { name: 'dot', source: './root-plugin' },
        ],
      }),
      'utf-8',
    );
    await addLocalDirectoryMarketplace(marketRoot);
    setUserPluginsRoot(userRoot);

    const bare = await installFromMarketplace({
      marketplaceName: 'src-mkt',
      pluginName: 'bare',
      scope: 'user',
      workspaceRoot: null,
    });
    expect(bare.ok).toBe(true);
    await expect(fs.stat(path.join(userRoot, 'bare', 'async.plugin.json'))).resolves.toBeTruthy();

    const dot = await installFromMarketplace({
      marketplaceName: 'src-mkt',
      pluginName: 'dot',
      scope: 'user',
      workspaceRoot: null,
    });
    expect(dot.ok).toBe(true);
    await expect(fs.stat(path.join(userRoot, 'dot', 'async.plugin.json'))).resolves.toBeTruthy();
  });

  it('插件名包含路径穿越时在读取清单前直接拒绝', async () => {
    const marketRoot = await createTempDir('yuna-src-mkt-');
    const userRoot = await createTempDir('yuna-src-user-');
    await writePluginDir(path.join(marketRoot, 'safe-plugin'), 'safe');
    await fs.writeFile(
      path.join(marketRoot, 'marketplace.json'),
      JSON.stringify({ name: 'guard-mkt', plugins: [{ name: 'safe', source: './safe-plugin' }] }),
      'utf-8',
    );
    await addLocalDirectoryMarketplace(marketRoot);
    setUserPluginsRoot(userRoot);

    const result = await installFromMarketplace({
      marketplaceName: 'guard-mkt',
      pluginName: '../escape',
      scope: 'user',
      workspaceRoot: null,
    });
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/plugin-name-traversal/);
    await expect(fs.stat(path.join(userRoot, 'escape'))).rejects.toBeTruthy();
  });

  it('裸名缺少 metadata.pluginRoot 时给出明确错误', async () => {
    const marketRoot = await createTempDir('yuna-src-mkt-');
    const userRoot = await createTempDir('yuna-src-user-');
    await writePluginDir(path.join(marketRoot, 'bare-plugin'), 'bare');
    await fs.writeFile(
      path.join(marketRoot, 'marketplace.json'),
      JSON.stringify({ name: 'no-root-mkt', plugins: [{ name: 'bare', source: 'bare-plugin' }] }),
      'utf-8',
    );
    await addLocalDirectoryMarketplace(marketRoot);
    setUserPluginsRoot(userRoot);

    const result = await installFromMarketplace({
      marketplaceName: 'no-root-mkt',
      pluginName: 'bare',
      scope: 'user',
      workspaceRoot: null,
    });
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/pluginRoot/);
  });
});
