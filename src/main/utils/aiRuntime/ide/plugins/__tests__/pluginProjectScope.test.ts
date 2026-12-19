/**
 * pluginProjectScope 测试 — 插件 project 域安装与卸载
 *
 * 覆盖：project 安装落入工作区 .yuna/plugins 且扫描可见 / 无工作区报
 * project-scope-requires-workspace / uninstall 放行项目根内目录 / 拒绝两个根之外的目录
 */
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';

// info mock 变量声明（jest.mock 工厂闭包延迟引用，jest 约定 mock 前缀）
const mockReadIdeWorkspaceRoot = jest.fn();
const mockReadIdeRootForWindow = jest.fn();
const mockBroadcastPluginsChanged = jest.fn();

// info mock 工作区根读取（getProjectPluginsRoot 内部动态 import 的数据源：
// info 无窗口身份走全局根；带窗口身份走窗口级根）
jest.mock('../../../../nodeServer/server/ideAsync/workspaceRpc', () => ({
  readIdeWorkspaceRoot: () => mockReadIdeWorkspaceRoot(),
  readIdeRootForWindow: (winId: string) => mockReadIdeRootForWindow(winId),
}));

// info 隔离窗口广播模块（依赖 electron 运行时与全量 main.ts，单测置空）
jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
  broadcastToYunaWindows: () => mockBroadcastPluginsChanged(),
  getYunaWindowById: () => null,
}));

import pluginRpcHandler from '../../../../nodeServer/server/ideAsync/pluginRpc';
import {
  clearIdePluginStore,
  installPluginFromDirectory,
  scanInstalledPlugins,
  setUserPluginsRoot,
} from '../PluginManagerService';

/** 构造 RPC 入参（LogicFuncProps 最小形状；headers.host 必填：入口回环校验 fail-closed） */
function makeProps(body: Record<string, unknown>): Parameters<typeof pluginRpcHandler>[0] {
  return { requestBody: { body, headers: { host: '127.0.0.1:10197' } } } as unknown as Parameters<
    typeof pluginRpcHandler
  >[0];
}

/** 临时目录集合（afterEach 统一清理） */
const tempDirs: string[] = [];

/** 创建临时插件源目录（含合法清单与一个技能文件） */
async function createSourcePlugin(name: string): Promise<string> {
  // info 父目录一并登记清理，避免临时目录泄漏
  const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-plugin-src-'));
  tempDirs.push(parent);
  const dir = path.join(parent, name);
  await fs.mkdir(path.join(dir, 'skills', 'demo'), { recursive: true });
  await fs.writeFile(
    path.join(dir, 'async.plugin.json'),
    JSON.stringify({ name, version: '1.0.0', description: '测试插件' }),
    'utf-8',
  );
  await fs.writeFile(path.join(dir, 'skills', 'demo', 'SKILL.md'), '# demo', 'utf-8');
  tempDirs.push(dir);
  return dir;
}

/** 创建临时空目录（工作区根 / 根外非法目标等场景） */
async function createTempDir(prefix: string): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

beforeEach(() => {
  // info 仅重置本文件 mock，避免 wipe 掉 electron-store 全局 mock 的实现
  mockReadIdeWorkspaceRoot.mockReset();
  mockReadIdeRootForWindow.mockReset();
  mockBroadcastPluginsChanged.mockReset();
  clearIdePluginStore();
});

/** 删除单个目录（Windows 句柄瞬时占用时重试） */
async function rmRetry(dir: string): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      await fs.rm(dir, { recursive: true, force: true });
      return;
    } catch {
      // info 末次仍失败则抛出，其余静默重试
      if (attempt === 2) {
        throw new Error(`cleanup failed: ${dir}`);
      }
      await new Promise((r) => setTimeout(r, 50));
    }
  }
}

afterEach(async () => {
  // info 串行清理，规避 Windows 并发删除的句柄冲突
  for (const dir of tempDirs) {
    await rmRetry(dir);
  }
  tempDirs.length = 0;
});

describe('installPluginFromDirectory 安装域', () => {
  it('project 域安装落入工作区 .yuna/plugins 且扫描可见', async () => {
    const wsRoot = await createTempDir('yuna-plugin-ws-');
    const sourceDir = await createSourcePlugin('proj-plug');
    mockReadIdeWorkspaceRoot.mockReturnValue(wsRoot);

    const r = await installPluginFromDirectory(sourceDir, 'project');
    expect(r.ok).toBe(true);

    // info 目标目录含递归复制的清单与技能文件
    const targetDir = path.join(wsRoot, '.yuna', 'plugins', path.basename(sourceDir));
    await expect(
      fs.readFile(path.join(targetDir, 'async.plugin.json'), 'utf-8'),
    ).resolves.toContain('proj-plug');
    await expect(
      fs.readFile(path.join(targetDir, 'skills', 'demo', 'SKILL.md'), 'utf-8'),
    ).resolves.toBe('# demo');

    // info 安装后即可被双根扫描发现且标记为 project 域
    const scanned = await scanInstalledPlugins();
    const found = scanned.find((p) => p.installDir === targetDir);
    expect(found?.scope).toBe('project');
    expect(found?.pluginName).toBe('proj-plug');
  });

  it('无工作区时 project 域安装报 project-scope-requires-workspace', async () => {
    const sourceDir = await createSourcePlugin('no-ws-plug');
    mockReadIdeWorkspaceRoot.mockReturnValue(null);

    const r = await installPluginFromDirectory(sourceDir, 'project');
    expect(r).toEqual({ ok: false, error: 'project-scope-requires-workspace' });
  });

  it('project 域安装按调用窗口根解析（窗口根 ≠ 全局根）', async () => {
    const globalRoot = await createTempDir('yuna-plugin-global-');
    const winRoot = await createTempDir('yuna-plugin-win-');
    const sourceDir = await createSourcePlugin('win-plug');
    // info 全局根与窗口根不同口径：安装必须落窗口根，证明按调用窗口解析
    mockReadIdeWorkspaceRoot.mockReturnValue(globalRoot);
    mockReadIdeRootForWindow.mockImplementation((winId: string) =>
      winId === 'win-x' ? winRoot : null,
    );

    const r = await pluginRpcHandler(
      makeProps({
        action: 'plugins:install',
        yunaWinId: 'win-x',
        payload: { pluginName: sourceDir, scope: 'project' },
      }),
    );
    expect(r.ok).toBe(true);
    await expect(
      fs.stat(path.join(winRoot, '.yuna', 'plugins', path.basename(sourceDir))),
    ).resolves.toBeTruthy();
    // info 全局根下未产生任何项目插件目录
    await expect(fs.stat(path.join(globalRoot, '.yuna', 'plugins'))).rejects.toThrow();
  });

  it('user 域默认落入用户插件根（回归保护）', async () => {
    const userRoot = await createTempDir('yuna-plugin-user-');
    const sourceDir = await createSourcePlugin('user-plug');
    setUserPluginsRoot(userRoot);

    const r = await installPluginFromDirectory(sourceDir);
    expect(r.ok).toBe(true);
    await expect(
      fs.stat(path.join(userRoot, path.basename(sourceDir), 'async.plugin.json')),
    ).resolves.toBeTruthy();
  });
});

describe('pluginRpc plugins:uninstall 双根校验', () => {
  it('放行项目插件根内目录并真实删除', async () => {
    const wsRoot = await createTempDir('yuna-plugin-ws-');
    const sourceDir = await createSourcePlugin('un-plug');
    mockReadIdeWorkspaceRoot.mockReturnValue(wsRoot);

    // info 先经服务层装入项目根，再走 RPC 卸载
    await installPluginFromDirectory(sourceDir, 'project');
    const installDir = path.join(wsRoot, '.yuna', 'plugins', path.basename(sourceDir));

    const resp = await pluginRpcHandler(
      makeProps({ action: 'plugins:uninstall', payload: { installDir } }),
    );
    expect(resp.ok).toBe(true);
    await expect(fs.stat(installDir)).rejects.toThrow();
  });

  it('拒绝两个根之外的目录且不删除', async () => {
    const wsRoot = await createTempDir('yuna-plugin-ws-');
    const evilDir = await createTempDir('yuna-plugin-evil-');
    const evilPlugin = path.join(evilDir, 'outside-plug');
    await fs.mkdir(evilPlugin);
    mockReadIdeWorkspaceRoot.mockReturnValue(wsRoot);

    const resp = await pluginRpcHandler(
      makeProps({ action: 'plugins:uninstall', payload: { installDir: evilPlugin } }),
    );
    expect(resp.ok).toBe(false);
    expect(resp.error).toBe('install-dir-outside-plugins-root');
    // info 根外目录保持原样
    await expect(fs.stat(evilPlugin)).resolves.toBeTruthy();
  });
});
