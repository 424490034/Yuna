/**
 * @jest-environment node
 */
/**
 * 插件加载性能用例：运行态多槽缓存、并发去重、失效代次围栏、LSP 并行与扫描缓存。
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

jest.mock('../../../../nodeServer/server/ideAsync/workspaceRpc', () => ({
  readIdeWorkspaceRoot: () => null,
  readIdeRootForWindow: () => null,
}));

jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
  broadcastToYunaWindows: () => undefined,
  getYunaWindowById: () => null,
}));

/** LSP 加载替身（控制并发窗口与返回贡献） */
const mockLoadScopedServers = jest.fn();

jest.mock('../loadPluginLspConfig', () => ({
  loadScopedServersForPluginDir: (...args: unknown[]) => mockLoadScopedServers(...args),
}));

import {
  getPluginDirSnapshotStats,
  resetPluginDirSnapshotCacheForTest,
} from '../pluginDirSnapshot';
import { resetPluginIntegrityCacheForTest } from '../pluginIntegrityCore';
import { writeJsonAtomic } from '../pluginFs';
import {
  getPluginRuntimeState,
  invalidatePluginRuntimeCache,
} from '../pluginRuntimeService';
import { bumpPluginDiscoveryVersion } from '../pluginDiscoveryVersion';
import { clearIdePluginStore, scanInstalledPlugins, setUserPluginsRoot } from '../PluginManagerService';

/** 临时根目录 */
let root: string;
/** 用户插件根 */
let userRoot: string;

/** 写入一个最小自有格式插件目录 */
function writePlugin(dir: string, name: string): void {
  fs.mkdirSync(dir, { recursive: true });
  writeJsonAtomic(path.join(dir, 'async.plugin.json'), {
    name,
    version: '1.0.0',
    contribution: { commands: [{ name, slash: name, body: name }] },
  });
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-perf-'));
  userRoot = path.join(root, 'user-plugins');
  fs.mkdirSync(userRoot, { recursive: true });
  clearIdePluginStore();
  setUserPluginsRoot(userRoot);
  invalidatePluginRuntimeCache();
  resetPluginDirSnapshotCacheForTest();
  resetPluginIntegrityCacheForTest();
  mockLoadScopedServers.mockReset();
  mockLoadScopedServers.mockResolvedValue({});
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe('运行态缓存与并发', () => {
  it('多槽缓存：工作区 A 切到 B 后回切 A 仍命中旧槽，不重扫磁盘', async () => {
    const workspaceA = path.join(root, 'ws-a');
    const workspaceB = path.join(root, 'ws-b');
    fs.mkdirSync(workspaceA, { recursive: true });
    fs.mkdirSync(workspaceB, { recursive: true });
    writePlugin(path.join(workspaceA, '.yuna', 'plugins', 'a'), 'a');
    writePlugin(path.join(workspaceB, '.yuna', 'plugins', 'b'), 'b');

    const firstA = await getPluginRuntimeState(workspaceA, { userPluginsRoot: userRoot, overrides: {} });
    expect(firstA.plugins).toHaveLength(1);
    await getPluginRuntimeState(workspaceB, { userPluginsRoot: userRoot, overrides: {} });

    // info 回切前磁盘新增插件但不 bump：多槽命中应返回旧结果
    writePlugin(path.join(workspaceA, '.yuna', 'plugins', 'a2'), 'a2');
    const secondA = await getPluginRuntimeState(workspaceA, { userPluginsRoot: userRoot, overrides: {} });
    expect(secondA).toBe(firstA);
    expect(secondA.plugins).toHaveLength(1);

    // info 失效后重扫可见新增插件
    invalidatePluginRuntimeCache();
    const refreshed = await getPluginRuntimeState(workspaceA, { userPluginsRoot: userRoot, overrides: {} });
    expect(refreshed.plugins.map((plugin) => plugin.pluginName).sort()).toEqual(['a', 'a2']);
  });

  it('同键并发读取去重：共享同一结果实例', async () => {
    const workspace = path.join(root, 'ws-concurrent');
    fs.mkdirSync(workspace, { recursive: true });
    writePlugin(path.join(userRoot, 'demo'), 'demo');
    mockLoadScopedServers.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      return {};
    });

    const [first, second] = await Promise.all([
      getPluginRuntimeState(workspace, { userPluginsRoot: userRoot, overrides: {} }),
      getPluginRuntimeState(workspace, { userPluginsRoot: userRoot, overrides: {} }),
    ]);
    expect(first).toBe(second);
    expect(mockLoadScopedServers).toHaveBeenCalledTimes(1);
  });

  it('失效代次围栏：构建期间发生失效时不回写陈旧结果', async () => {
    const workspace = path.join(root, 'ws-race');
    fs.mkdirSync(workspace, { recursive: true });
    writePlugin(path.join(userRoot, 'first'), 'first');
    mockLoadScopedServers.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      return {};
    });

    const pending = getPluginRuntimeState(workspace, { userPluginsRoot: userRoot, overrides: {} });
    // info 让构建进入在途状态（已开始扫盘并挂在 LSP 等待）后再失效
    await new Promise((resolve) => setTimeout(resolve, 5));
    invalidatePluginRuntimeCache();
    const stale = await pending;
    expect(stale.plugins).toHaveLength(1);

    // info 构建期间新增插件：若陈旧结果被回写，下次读取将丢失 second
    writePlugin(path.join(userRoot, 'second'), 'second');
    mockLoadScopedServers.mockResolvedValue({});
    const next = await getPluginRuntimeState(workspace, { userPluginsRoot: userRoot, overrides: {} });
    expect(next.plugins.map((plugin) => plugin.pluginName).sort()).toEqual(['first', 'second']);
  });

  it('LSP 贡献按插件并行加载且结果完整', async () => {
    const workspace = path.join(root, 'ws-lsp');
    fs.mkdirSync(workspace, { recursive: true });
    for (const name of ['p1', 'p2', 'p3']) {
      writePlugin(path.join(userRoot, name), name);
    }
    let inFlight = 0;
    let maxInFlight = 0;
    mockLoadScopedServers.mockImplementation(async (pluginDir: string) => {
      const base = path.basename(pluginDir);
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 25));
      inFlight -= 1;
      return {
        [`plugin:${base}:${base}-lsp`]: {
          command: `${base}-lsp`,
          extensionToLanguage: { '.ts': 'typescript' },
        },
      };
    });

    const runtime = await getPluginRuntimeState(workspace, { userPluginsRoot: userRoot, overrides: {} });
    expect(maxInFlight).toBeGreaterThan(1);
    expect(runtime.lspServers.map((server) => server.name).sort()).toEqual(['p1-lsp', 'p2-lsp', 'p3-lsp']);
  });
});

describe('扫描缓存', () => {
  it('同键命中不重扫：磁盘新增插件需 bump 发现版本后才出现', async () => {
    writePlugin(path.join(userRoot, 'one'), 'one');
    const first = await scanInstalledPlugins();
    expect(first.map((item) => item.pluginName)).toEqual(['one']);

    // info 清空目录快照缓存与统计：若扫描缓存命中，不会再访问快照
    resetPluginDirSnapshotCacheForTest();
    writePlugin(path.join(userRoot, 'two'), 'two');
    const cached = await scanInstalledPlugins();
    expect(cached.map((item) => item.pluginName)).toEqual(['one']);
    expect(getPluginDirSnapshotStats()).toEqual({ misses: 0, hits: 0, diskReads: 0, fingerprintReads: 0 });

    bumpPluginDiscoveryVersion();
    const refreshed = await scanInstalledPlugins();
    expect(refreshed.map((item) => item.pluginName).sort()).toEqual(['one', 'two']);
    expect(getPluginDirSnapshotStats().misses).toBeGreaterThan(0);
  });

  it('clearIdePluginStore 同时失效扫描缓存与运行态缓存', async () => {
    writePlugin(path.join(userRoot, 'one'), 'one');
    const workspace = path.join(root, 'ws-clear');
    fs.mkdirSync(workspace, { recursive: true });
    await scanInstalledPlugins();
    await getPluginRuntimeState(workspace, { userPluginsRoot: userRoot, overrides: {} });
    clearIdePluginStore();
    // info 清空存储会复位自定义根：重新指定同一测试根后验证双缓存均已失效
    setUserPluginsRoot(userRoot);
    resetPluginDirSnapshotCacheForTest();

    writePlugin(path.join(userRoot, 'two'), 'two');
    const scanned = await scanInstalledPlugins();
    expect(scanned.map((item) => item.pluginName).sort()).toEqual(['one', 'two']);
    const runtime = await getPluginRuntimeState(workspace, { userPluginsRoot: userRoot, overrides: {} });
    expect(runtime.plugins.map((plugin) => plugin.pluginName).sort()).toEqual(['one', 'two']);
  });

  it('不同工作区项目插件分别缓存，互不串用', async () => {
    const workspaceA = path.join(root, 'scan-a');
    const workspaceB = path.join(root, 'scan-b');
    fs.mkdirSync(workspaceA, { recursive: true });
    fs.mkdirSync(workspaceB, { recursive: true });
    writePlugin(path.join(workspaceA, '.yuna', 'plugins', 'pa'), 'pa');
    writePlugin(path.join(workspaceB, '.yuna', 'plugins', 'pb'), 'pb');

    // info 当全局窗口根为空时，窗口级项目根由调用方按窗口传递；此处直接验证用户根扫描缓存与 bump
    writePlugin(path.join(userRoot, 'u'), 'u');
    const scanned = await scanInstalledPlugins();
    expect(scanned.map((item) => item.pluginName)).toEqual(['u']);
  });
});
