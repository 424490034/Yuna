/**
 * @jest-environment node
 */
// info 安装进度与取消用例：阶段回调顺序、取消后旧版本保持不变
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

import { clearIdePluginStore, setUserPluginsRoot } from '../PluginManagerService';
import { installMarketplacePlugin, type PluginInstallStage } from '../pluginInstall';
import { addLocalDirectoryMarketplace } from '../marketplaceStore';
import { readYunaPluginInstallMetaSync } from '../pluginFs';

// info 用例临时目录集合
const tempDirs: string[] = [];

/** 创建并登记临时目录 */
async function createTempDir(prefix: string): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

/** 写插件目录清单与技能文件 */
async function writePluginDir(dir: string, name: string, version: string): Promise<void> {
  await fs.mkdir(path.join(dir, 'skills', 'demo'), { recursive: true });
  await fs.writeFile(path.join(dir, 'plugin.json'), JSON.stringify({ name, version, skills: ['skills'] }), 'utf-8');
  await fs.writeFile(path.join(dir, 'skills', 'demo', 'SKILL.md'), `# ${name} ${version}`, 'utf-8');
}

/** 创建本地市场并登记 */
async function createMarketplace(version: string): Promise<string> {
  const root = await createTempDir('yuna-install-progress-mkt-');
  await writePluginDir(path.join(root, 'demo'), 'demo', version);
  await fs.writeFile(
    path.join(root, 'marketplace.json'),
    JSON.stringify({ name: 'progress-market', plugins: [{ name: 'demo', source: './demo' }] }),
    'utf-8',
  );
  await addLocalDirectoryMarketplace(root);
  return root;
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

describe('installMarketplacePlugin 进度与取消', () => {
  test('按阶段顺序上报进度', async () => {
    const userRoot = await createTempDir('yuna-install-progress-user-');
    setUserPluginsRoot(userRoot);
    await createMarketplace('1.0.0');
    const stages: PluginInstallStage[] = [];

    const result = await installMarketplacePlugin({
      marketplaceName: 'progress-market',
      pluginName: 'demo',
      scope: 'user',
      workspaceRoot: null,
      onStage: (stage) => stages.push(stage),
    });

    expect(result.installDir).toContain('demo');
    expect(stages).toEqual(['resolving', 'materializing', 'verifying', 'writing']);
  });

  test('提交前取消安装时旧版本保持可用', async () => {
    const userRoot = await createTempDir('yuna-install-cancel-user-');
    setUserPluginsRoot(userRoot);
    await createMarketplace('1.0.0');
    const first = await installMarketplacePlugin({
      marketplaceName: 'progress-market',
      pluginName: 'demo',
      scope: 'user',
      workspaceRoot: null,
    });
    expect(readYunaPluginInstallMetaSync(first.installDir)?.version).toBe('1.0.0');

    // info 市场升级到 2.0.0 后在提交前取消
    const marketRoot = await createTempDir('yuna-install-cancel-mkt2-');
    await writePluginDir(path.join(marketRoot, 'demo'), 'demo', '2.0.0');
    await fs.writeFile(
      path.join(marketRoot, 'marketplace.json'),
      JSON.stringify({ name: 'progress-market', plugins: [{ name: 'demo', source: './demo' }] }),
      'utf-8',
    );
    await addLocalDirectoryMarketplace(marketRoot);
    const controller = new AbortController();

    await expect(
      installMarketplacePlugin({
        marketplaceName: 'progress-market',
        pluginName: 'demo',
        scope: 'user',
        workspaceRoot: null,
        signal: controller.signal,
        onStage: (stage) => {
          if (stage === 'verifying') {
            controller.abort();
          }
        },
      }),
    ).rejects.toThrow('install-cancelled');

    // info 旧副本与元数据保持原样，不被半成品覆盖
    expect(readYunaPluginInstallMetaSync(first.installDir)?.version).toBe('1.0.0');
    const skill = await fs.readFile(path.join(first.installDir, 'skills', 'demo', 'SKILL.md'), 'utf-8');
    expect(skill).toContain('1.0.0');
  });

  test('已取消的 signal 在克隆前直接拒绝', async () => {
    const userRoot = await createTempDir('yuna-install-cancel-user2-');
    setUserPluginsRoot(userRoot);
    await createMarketplace('1.0.0');
    const controller = new AbortController();
    controller.abort();

    await expect(
      installMarketplacePlugin({
        marketplaceName: 'progress-market',
        pluginName: 'demo',
        scope: 'user',
        workspaceRoot: null,
        signal: controller.signal,
      }),
    ).rejects.toThrow('install-cancelled');
  });
});
