/**
 * @jest-environment node
 */
/**
 * pluginRuntimeController 测试 — 运行时启停、贡献注册/注销、热更新与失败隔离。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

jest.mock('electron', () => ({
  app: {
    getPath: () => os.tmpdir(),
    getAppPath: () => process.cwd(),
  },
}));

import {
  activatePlugin,
  clearPluginRuntimeActivations,
  deactivatePlugin,
  disablePlugin,
  getPluginActivation,
  listPluginActivationFailures,
  reloadPlugin,
  syncPluginActivations,
} from '../pluginRuntimeController';
import { clearSettingsForTests, lookupSetting } from '../../settings/settingsRegistryCore';

let root: string;
let pluginDir: string;

beforeEach(() => {
  clearSettingsForTests();
  clearPluginRuntimeActivations();
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-runtime-controller-'));
  pluginDir = path.join(root, 'demo');
  fs.mkdirSync(pluginDir, { recursive: true });
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

/** 写入插件清单（可覆盖设置键） */
function writeManifest(settingsKey = 'mode'): void {
  fs.writeFileSync(
    path.join(pluginDir, 'async.plugin.json'),
    JSON.stringify({
      name: 'demo',
      version: '1.0.0',
      contribution: {
        commands: [{ name: 'run', body: 'run body' }],
        settings: [{ key: settingsKey, type: 'string', default: 'on', description: '开关' }],
      },
    }),
    'utf8',
  );
}

describe('activatePlugin / deactivatePlugin 贡献注册与注销', () => {
  it('启用注册贡献与设置，停用注销设置', () => {
    writeManifest();
    const result = activatePlugin({ installDir: pluginDir, scope: 'user' });
    expect(result.ok).toBe(true);
    expect(getPluginActivation(pluginDir)).toBeDefined();
    expect(lookupSetting('plugin.demo.mode')).toBeDefined();

    const removed = deactivatePlugin(pluginDir);
    expect(removed).toBe(true);
    expect(getPluginActivation(pluginDir)).toBeUndefined();
    expect(lookupSetting('plugin.demo.mode')).toBeUndefined();
  });

  it('重复激活幂等，disable 等同停用', () => {
    writeManifest();
    expect(activatePlugin({ installDir: pluginDir, scope: 'user' }).ok).toBe(true);
    expect(activatePlugin({ installDir: pluginDir, scope: 'user' }).ok).toBe(true);
    expect(disablePlugin(pluginDir)).toBe(true);
    expect(getPluginActivation(pluginDir)).toBeUndefined();
  });

  it('清单非法时激活失败并记录原因，不注册任何设置', () => {
    fs.writeFileSync(path.join(pluginDir, 'async.plugin.json'), JSON.stringify({ version: '1.0.0' }), 'utf8');
    const result = activatePlugin({ installDir: pluginDir, scope: 'user' });
    expect(result.ok).toBe(false);
    expect(getPluginActivation(pluginDir)).toBeUndefined();
    expect(lookupSetting('plugin.demo.mode')).toBeUndefined();
    expect(listPluginActivationFailures()).toHaveLength(1);
  });
});

describe('reloadPlugin 配置热更新', () => {
  it('清单设置键变化后热更新，旧设置注销新设置生效', () => {
    writeManifest('mode');
    expect(activatePlugin({ installDir: pluginDir, scope: 'user' }).ok).toBe(true);
    expect(lookupSetting('plugin.demo.mode')).toBeDefined();

    writeManifest('level');
    const reloaded = reloadPlugin({ installDir: pluginDir, scope: 'user' });
    expect(reloaded.ok).toBe(true);
    expect(lookupSetting('plugin.demo.mode')).toBeUndefined();
    expect(lookupSetting('plugin.demo.level')).toBeDefined();
  });

  it('热更新失败时回滚旧贡献', () => {
    writeManifest('mode');
    expect(activatePlugin({ installDir: pluginDir, scope: 'user' }).ok).toBe(true);

    fs.writeFileSync(path.join(pluginDir, 'async.plugin.json'), '{broken', 'utf8');
    const reloaded = reloadPlugin({ installDir: pluginDir, scope: 'user' });
    expect(reloaded.ok).toBe(false);
    // info 失败后恢复旧激活，贡献保持可用
    expect(getPluginActivation(pluginDir)).toBeDefined();
    expect(lookupSetting('plugin.demo.mode')).toBeDefined();
  });
});

describe('syncPluginActivations 失败隔离', () => {
  it('单个插件失败不影响其他插件启用', () => {
    writeManifest();
    const brokenDir = path.join(root, 'broken');
    fs.mkdirSync(brokenDir, { recursive: true });
    fs.writeFileSync(path.join(brokenDir, 'async.plugin.json'), '{broken', 'utf8');

    const result = syncPluginActivations([
      { installDir: pluginDir, scope: 'user' },
      { installDir: brokenDir, scope: 'user' },
    ]);
    expect(result.activated).toEqual([path.resolve(pluginDir)]);
    expect(result.failures).toHaveLength(1);
    expect(result.failures[0].installDir).toBe(path.resolve(brokenDir));
    expect(getPluginActivation(pluginDir)).toBeDefined();

    // info 目标列表移除后自动停用并注销
    const synced = syncPluginActivations([]);
    expect(synced.deactivated).toEqual([path.resolve(pluginDir)]);
    expect(lookupSetting('plugin.demo.mode')).toBeUndefined();
  });

  it('空 installDir 目标被跳过（cordis 聚合视图无安装目录，非激活对象）', () => {
    writeManifest();
    const result = syncPluginActivations([
      { installDir: pluginDir, scope: 'user' },
      { installDir: '', scope: 'user' },
      { installDir: '   ', scope: 'user' },
    ] as Parameters<typeof syncPluginActivations>[0]);
    // info 只有真实安装目录参与激活：空目录目标静默跳过（不进 failures、不触发相对路径扫描）
    expect(result.activated).toEqual([path.resolve(pluginDir)]);
    expect(result.failures).toHaveLength(0);
  });
});
