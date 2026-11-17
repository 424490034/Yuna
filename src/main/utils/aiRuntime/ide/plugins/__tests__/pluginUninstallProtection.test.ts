/**
 * pluginUninstallProtection 测试 — 卸载前汇总各项目 registry 的引用保护
 *
 * 覆盖：项目 registry 不可读时不删共享目录、失效项目根自动从索引剔除、
 * 无引用时正常删除并清理索引。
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
  installPluginFromDirectory,
  readIndexedProjectPluginRoots,
  registerProjectPluginRoot,
  setUserPluginsRoot,
  uninstallPlugin,
} from '../PluginManagerService';

/** 临时目录集合（afterEach 统一清理） */
const tempDirs: string[] = [];

/** 创建临时目录并登记清理 */
async function createTempDir(prefix: string): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

/** 创建可识别插件源目录 */
async function createSourcePlugin(name: string): Promise<string> {
  const parent = await createTempDir('yuna-uninstall-src-');
  const dir = path.join(parent, name);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(
    path.join(dir, 'async.plugin.json'),
    JSON.stringify({ name, version: '1.0.0' }),
    'utf-8',
  );
  return dir;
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

describe('uninstallPlugin 跨项目引用保护', () => {
  it('项目 registry 不可读时保留目录并仍清除本域记录', async () => {
    const userRoot = await createTempDir('yuna-uninstall-user-');
    const sourceDir = await createSourcePlugin('keep-plug');
    setUserPluginsRoot(userRoot);
    const installed = await installPluginFromDirectory(sourceDir);
    expect(installed.ok).toBe(true);
    // info 用普通文件充当项目根：readdir 抛错，模拟 registry 不可读
    const brokenRoot = path.join(await createTempDir('yuna-uninstall-broken-'), 'not-a-dir');
    await fs.writeFile(brokenRoot, 'x', 'utf-8');
    registerProjectPluginRoot(brokenRoot);

    const result = await uninstallPlugin(path.join(userRoot, 'keep-plug'));
    expect(result).toEqual({ ok: true, kept: true, reason: 'registry-unreadable' });
    await expect(fs.stat(path.join(userRoot, 'keep-plug', 'async.plugin.json'))).resolves.toBeTruthy();
  });

  it('物理删除失败只告警，不阻断卸载', async () => {
    const userRoot = await createTempDir('yuna-uninstall-user-');
    const sourceDir = await createSourcePlugin('busy-plug');
    setUserPluginsRoot(userRoot);
    await installPluginFromDirectory(sourceDir);
    const installDir = path.join(userRoot, 'busy-plug');
    const rmSpy = jest.spyOn(fs, 'rm').mockRejectedValueOnce(new Error('EBUSY: resource busy'));
    try {
      const result = await uninstallPlugin(installDir);
      expect(result).toEqual({ ok: true });
      expect(rmSpy).toHaveBeenCalled();
      // info 删除失败时目录保留，但卸载本身成功（记录已清除）
      await expect(fs.stat(path.join(installDir, 'async.plugin.json'))).resolves.toBeTruthy();
    } finally {
      rmSpy.mockRestore();
    }
  });

  it('失效项目根从索引剔除后正常删除', async () => {
    const userRoot = await createTempDir('yuna-uninstall-user-');
    const sourceDir = await createSourcePlugin('drop-plug');
    setUserPluginsRoot(userRoot);
    await installPluginFromDirectory(sourceDir);
    const missingRoot = path.join(await createTempDir('yuna-uninstall-missing-'), 'gone');
    registerProjectPluginRoot(missingRoot);
    expect(readIndexedProjectPluginRoots()).toContain(path.resolve(missingRoot));

    const result = await uninstallPlugin(path.join(userRoot, 'drop-plug'));
    expect(result).toEqual({ ok: true });
    await expect(fs.stat(path.join(userRoot, 'drop-plug'))).rejects.toThrow();
    // info 失效项目根（不存在）不阻断删除并从索引剔除
    expect(readIndexedProjectPluginRoots()).not.toContain(path.resolve(missingRoot));
  });

  it('dry-run 只预览删除，不改目录与索引', async () => {
    const userRoot = await createTempDir('yuna-uninstall-user-');
    const sourceDir = await createSourcePlugin('preview-plug');
    setUserPluginsRoot(userRoot);
    await installPluginFromDirectory(sourceDir);
    const installDir = path.join(userRoot, 'preview-plug');
    registerProjectPluginRoot(await createTempDir('yuna-uninstall-other-'));

    const preview = await uninstallPlugin(installDir, { dryRun: true });
    expect(preview).toEqual({ ok: true, dryRun: true, wouldDelete: true });
    await expect(fs.stat(path.join(installDir, 'async.plugin.json'))).resolves.toBeTruthy();
    expect(readIndexedProjectPluginRoots()).toHaveLength(1);
  });

  it('dry-run 在引用保护命中时报告保留原因', async () => {
    const userRoot = await createTempDir('yuna-uninstall-user-');
    const sourceDir = await createSourcePlugin('keep-preview-plug');
    setUserPluginsRoot(userRoot);
    await installPluginFromDirectory(sourceDir);
    const installDir = path.join(userRoot, 'keep-preview-plug');
    const brokenRoot = path.join(await createTempDir('yuna-uninstall-broken-'), 'not-a-dir');
    await fs.writeFile(brokenRoot, 'x', 'utf-8');
    registerProjectPluginRoot(brokenRoot);

    const preview = await uninstallPlugin(installDir, { dryRun: true });
    expect(preview).toEqual({
      ok: true,
      dryRun: true,
      wouldDelete: false,
      kept: true,
      reason: 'registry-unreadable',
    });
    await expect(fs.stat(path.join(installDir, 'async.plugin.json'))).resolves.toBeTruthy();
  });
});
