/**
 * pluginRuntimeEnable 测试 — 运行时启停接线、失败回滚与配置热更新。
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

import {
  clearIdePluginStore,
  installPluginFromDirectory,
  reloadPluginRuntime,
  setPluginEnabled,
  setUserPluginsRoot,
} from '../PluginManagerService';
import {
  clearPluginRuntimeActivations,
  getPluginActivation,
} from '../pluginRuntimeController';
import { clearSettingsForTests, lookupSetting } from '../../settings/settingsRegistryCore';

let root: string;
let userRoot: string;

beforeEach(async () => {
  clearSettingsForTests();
  clearPluginRuntimeActivations();
  clearIdePluginStore();
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-runtime-enable-'));
  userRoot = path.join(root, 'plugins');
  setUserPluginsRoot(userRoot);
});

afterEach(async () => {
  clearPluginRuntimeActivations();
  await fs.rm(root, { recursive: true, force: true }).catch(() => undefined);
});

/** 创建并安装一个可识别插件（含设置贡献） */
async function installDemo(settingsKey = 'mode'): Promise<string> {
  const source = path.join(root, 'src', 'demo');
  await fs.mkdir(source, { recursive: true });
  await fs.writeFile(
    path.join(source, 'async.plugin.json'),
    JSON.stringify({
      name: 'demo',
      version: '1.0.0',
      contribution: {
        settings: [{ key: settingsKey, type: 'string', default: 'on', description: '开关' }],
      },
    }),
    'utf8',
  );
  const installed = await installPluginFromDirectory(source);
  expect(installed.ok).toBe(true);
  return path.join(userRoot, 'demo');
}

/** 读取安装元数据 */
async function readMeta(installDir: string): Promise<Record<string, unknown>> {
  return JSON.parse(await fs.readFile(path.join(installDir, '.yuna-plugin.json'), 'utf8')) as Record<string, unknown>;
}

describe('setPluginEnabled 运行时接线', () => {
  it('启用激活贡献，停用注销贡献', async () => {
    const installDir = await installDemo();
    const enabled = await setPluginEnabled(installDir, true);
    expect(enabled).toEqual({ ok: true });
    expect(getPluginActivation(installDir)).toBeDefined();
    expect(lookupSetting('plugin.demo.mode')).toBeDefined();

    const disabled = await setPluginEnabled(installDir, false);
    expect(disabled).toEqual({ ok: true });
    expect(getPluginActivation(installDir)).toBeUndefined();
    expect(lookupSetting('plugin.demo.mode')).toBeUndefined();
    expect(await readMeta(installDir)).toMatchObject({ disabled: true });
  });

  it('激活失败时回滚为停用并返回错误', async () => {
    const installDir = await installDemo();
    // info 先停用，再破坏清单后重新启用（模拟清单损坏）
    expect((await setPluginEnabled(installDir, false)).ok).toBe(true);
    await fs.rm(path.join(installDir, 'async.plugin.json'));
    const result = await setPluginEnabled(installDir, true);
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/manifest/i);
    expect(getPluginActivation(installDir)).toBeUndefined();
    expect(lookupSetting('plugin.demo.mode')).toBeUndefined();
    expect(await readMeta(installDir)).toMatchObject({ disabled: true });
  });
});

describe('reloadPluginRuntime 配置热更新', () => {
  it('清单设置键变化后无需重启即生效', async () => {
    const installDir = await installDemo('mode');
    expect((await setPluginEnabled(installDir, true)).ok).toBe(true);
    expect(lookupSetting('plugin.demo.mode')).toBeDefined();

    const manifestPath = path.join(installDir, 'async.plugin.json');
    const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8')) as Record<string, unknown>;
    await fs.writeFile(
      manifestPath,
      JSON.stringify({
        ...manifest,
        contribution: { settings: [{ key: 'level', type: 'string', default: '1', description: '级别' }] },
      }),
      'utf8',
    );

    const reloaded = await reloadPluginRuntime(installDir);
    expect(reloaded.ok).toBe(true);
    expect(lookupSetting('plugin.demo.mode')).toBeUndefined();
    expect(lookupSetting('plugin.demo.level')).toBeDefined();
  });
});
