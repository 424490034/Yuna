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

/** cordis 激活替身（控制宿主接入在途窗口） */
const mockActivateCordisPlugin = jest.fn();
/** cordis 停用替身 */
const mockDeactivateCordisPlugin = jest.fn();

jest.mock('../cordis/cordisActivation', () => ({
  activateCordisPlugin: (...args: unknown[]) => mockActivateCordisPlugin(...args),
  deactivateCordisPlugin: (...args: unknown[]) => mockDeactivateCordisPlugin(...args),
}));

/** 依赖物化替身（隔离包管理器安装） */
jest.mock('../pluginDependencyMaterialize', () => ({
  ensurePluginDependenciesMaterializedAsync: jest.fn(async () => ({ ok: true, root: '' })),
}));

/** 窗口广播替身 */
jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
  broadcastToYunaWindows: jest.fn(),
}));

import {
  activatePlugin,
  awaitPluginRuntimeSettledAsync,
  clearPluginRuntimeActivations,
  deactivatePlugin,
  disablePlugin,
  getPluginActivation,
  isPluginHostActivationPending,
  listPluginActivationFailures,
  pausePluginForReplacement,
  reloadPlugin,
  resumePluginAfterReplacement,
  syncPluginActivations,
} from '../pluginRuntimeController';
import { clearSettingsForTests, lookupSetting } from '../../settings/settingsRegistryCore';

let root: string;
let pluginDir: string;

beforeEach(() => {
  clearSettingsForTests();
  clearPluginRuntimeActivations();
  mockActivateCordisPlugin.mockReset();
  mockActivateCordisPlugin.mockResolvedValue({ ok: true, active: true });
  mockDeactivateCordisPlugin.mockReset();
  mockDeactivateCordisPlugin.mockResolvedValue(undefined);
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-runtime-controller-'));
  pluginDir = path.join(root, 'demo');
  fs.mkdirSync(pluginDir, { recursive: true });
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

/** 写入 cordis 插件包清单（dsh-bundle 入口形态） */
function writeBundleManifest(): void {
  fs.writeFileSync(
    path.join(pluginDir, 'package.json'),
    JSON.stringify({
      name: 'demo',
      version: '1.0.0',
      main: 'lib/index.js',
      peerDependencies: { '@deepseek-ai/cordis': '^4.0.0' },
    }),
    'utf8',
  );
  fs.mkdirSync(path.join(pluginDir, 'lib'), { recursive: true });
  fs.writeFileSync(path.join(pluginDir, 'lib', 'index.js'), 'export const name = "demo";\n', 'utf8');
}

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

describe('覆盖安装事务护栏', () => {
  it('pause 停用活跃插件并等待卸载收敛，resume 恢复旧激活', async () => {
    writeBundleManifest();
    expect(activatePlugin({ installDir: pluginDir, scope: 'user' }).ok).toBe(true);
    await awaitPluginRuntimeSettledAsync();
    expect(getPluginActivation(pluginDir)).toBeDefined();

    /** 放行在途卸载的信号 */
    let releaseDeactivation: (() => void) | undefined;
    mockDeactivateCordisPlugin.mockImplementationOnce(
      () => new Promise<void>((resolve) => { releaseDeactivation = resolve; }),
    );
    const pausing = pausePluginForReplacement(pluginDir);
    for (let attempt = 0; attempt < 20 && releaseDeactivation === undefined; attempt += 1) {
      await new Promise<void>((resolve) => setImmediate(resolve));
    }
    expect(getPluginActivation(pluginDir)).toBeUndefined();
    expect(releaseDeactivation).toBeDefined();
    releaseDeactivation?.();
    await expect(pausing).resolves.toBe(true);
    expect(mockDeactivateCordisPlugin).toHaveBeenCalledWith(pluginDir);

    await resumePluginAfterReplacement(pluginDir, 'user');
    expect(getPluginActivation(pluginDir)).toBeDefined();
    expect(mockActivateCordisPlugin).toHaveBeenCalledTimes(2);
  });

  it('无激活记录时不暂停、不触发运行时卸载', async () => {
    mockDeactivateCordisPlugin.mockClear();
    await expect(pausePluginForReplacement(pluginDir)).resolves.toBe(false);
    expect(mockDeactivateCordisPlugin).not.toHaveBeenCalled();
  });
});

describe('宿主接入在途状态', () => {
  it('bundle 插件宿主接入期间标记在途，收敛后解除', async () => {
    writeBundleManifest();
    /** 控制 cordis 激活完成时机的放行函数 */
    let releaseActivation: (value: { ok: boolean; active: boolean }) => void = () => undefined;
    mockActivateCordisPlugin.mockImplementationOnce(
      () =>
        new Promise<{ ok: boolean; active: boolean }>((resolve) => {
          releaseActivation = resolve;
        }),
    );

    const result = activatePlugin({ installDir: pluginDir, scope: 'user' });
    expect(result.ok).toBe(true);
    expect(isPluginHostActivationPending(pluginDir)).toBe(true);

    // info 等宿主接入任务真正进入 cordis 激活调用后再放行
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(mockActivateCordisPlugin).toHaveBeenCalledTimes(1);
    releaseActivation({ ok: true, active: true });
    await awaitPluginRuntimeSettledAsync();
    expect(isPluginHostActivationPending(pluginDir)).toBe(false);
  });

  it('停用 cordis 卸载同样登记在途，卸载完成才解除', async () => {
    writeBundleManifest();
    expect(activatePlugin({ installDir: pluginDir, scope: 'user' }).ok).toBe(true);
    await awaitPluginRuntimeSettledAsync();
    expect(isPluginHostActivationPending(pluginDir)).toBe(false);
    // info 隔离上一用例清理链可能触发的停用调用
    mockDeactivateCordisPlugin.mockClear();

    /** 控制 cordis 停用完成时机的放行函数 */
    let releaseDeactivation: (value: unknown) => void = () => undefined;
    mockDeactivateCordisPlugin.mockImplementationOnce(
      () =>
        new Promise<unknown>((resolve) => {
          releaseDeactivation = resolve;
        }),
    );

    expect(deactivatePlugin(pluginDir)).toBe(true);
    expect(isPluginHostActivationPending(pluginDir)).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(mockDeactivateCordisPlugin).toHaveBeenCalledTimes(1);

    releaseDeactivation(undefined);
    await awaitPluginRuntimeSettledAsync();
    expect(isPluginHostActivationPending(pluginDir)).toBe(false);
  });

  it('组合激活失败记录原因，成功重试后清除', async () => {
    writeBundleManifest();
    mockActivateCordisPlugin.mockResolvedValueOnce({
      ok: false,
      active: false,
      reason: 'plugin-patch-unavailable',
    });
    expect(activatePlugin({ installDir: pluginDir, scope: 'user' }).ok).toBe(true);
    await awaitPluginRuntimeSettledAsync();
    expect(listPluginActivationFailures()).toEqual([
      { installDir: pluginDir, error: 'plugin-patch-unavailable' },
    ]);

    mockActivateCordisPlugin.mockResolvedValueOnce({ ok: true, active: true });
    expect(deactivatePlugin(pluginDir)).toBe(true);
    await awaitPluginRuntimeSettledAsync();
    expect(activatePlugin({ installDir: pluginDir, scope: 'user' }).ok).toBe(true);
    await awaitPluginRuntimeSettledAsync();
    expect(listPluginActivationFailures()).toEqual([]);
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
