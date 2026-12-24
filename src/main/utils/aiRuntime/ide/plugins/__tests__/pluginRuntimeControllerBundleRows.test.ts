/**
 * @jest-environment node
 */
/**
 * pluginRuntimeController bundle 子行跟踪用例：只记录实际挂载成功的行，卸载时按实际集合单次回收。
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

/** cordis 激活替身 */
const mockActivateCordisPlugin = jest.fn(async () => ({ ok: true, active: true }));
/** cordis 停用替身 */
const mockDeactivateCordisPlugin = jest.fn(async () => undefined);
jest.mock('../cordis/cordisActivation', () => ({
  activateCordisPlugin: (...args: unknown[]) => mockActivateCordisPlugin(...(args as [])),
  deactivateCordisPlugin: (...args: unknown[]) => mockDeactivateCordisPlugin(...(args as [])),
}));

/** 依赖物化替身 */
jest.mock('../pluginDependencyMaterialize', () => ({
  ensurePluginDependenciesMaterializedAsync: jest.fn(async () => ({ ok: true, root: '' })),
}));

/** 窗口广播替身 */
jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
  broadcastToYunaWindows: jest.fn(),
}));

/** 清单转换替身 */
const mockConvertManifest = jest.fn();
jest.mock('../cordis/pluginManifestConvert', () => ({
  convertPluginManifest: (...args: unknown[]) => mockConvertManifest(...(args as [])),
}));

/** 入口解析替身 */
const mockResolveEntry = jest.fn();
jest.mock('../pluginEntryResolve', () => ({
  isEntryInsidePluginRoot: () => true,
  resolvePluginEntryModulePath: (...args: unknown[]) => mockResolveEntry(...(args as [])),
}));

/** 运行时根 Context 替身 */
const mockGetRootCtx = jest.fn(() => ({}) as unknown);
jest.mock('../cordis/cordisRuntime', () => ({
  getRootCtx: () => mockGetRootCtx(),
}));

/** bundle 行挂载/收集替身 */
const mockCollectBundleRows = jest.fn();
const mockMountPluginBundleRows = jest.fn();
const mockUnmountPluginBundleRows = jest.fn(async () => 0);
const mockReadEntryRowConfig = jest.fn(() => null);
jest.mock('../pluginBundleRowsMount', () => ({
  collectPluginBundleRows: (...args: unknown[]) => mockCollectBundleRows(...(args as [])),
  mountPluginBundleRows: (...args: unknown[]) => mockMountPluginBundleRows(...(args as [])),
  readEntryRowConfig: (...args: unknown[]) => mockReadEntryRowConfig(...(args as [])),
  unmountPluginBundleRows: (...args: unknown[]) => mockUnmountPluginBundleRows(...(args as [])),
}));

/** bundle 行底层卸载替身 */
const mockUnmountBundleRows = jest.fn(async () => 0);
jest.mock('../cordis/services/cordisBundleMount', () => ({
  unmountBundleRows: (...args: unknown[]) => mockUnmountBundleRows(...(args as [])),
}));

/** 配置与校验替身 */
jest.mock('../cordis/pluginConfigStore', () => ({
  readPluginConfig: () => ({}),
}));
jest.mock('../pluginRuntimeService', () => ({
  readContributionForPluginDir: () => ({ settings: [] }),
  invalidatePluginRuntimeCache: () => undefined,
}));
jest.mock('../pluginRuntimeValidation', () => ({
  assertPluginManifestValid: () => undefined,
  refreshInstalledPluginIntegrityLock: () => undefined,
}));
jest.mock('../pluginPreflightRuntime', () => ({
  runPluginPreflightForManifest: () => ({ blocked: false, results: [] }),
  runPluginInjectedServicesPreflight: () => ({ blocked: false, results: [] }),
}));
jest.mock('../pluginDirSnapshot', () => ({
  readPluginDirSnapshotSync: () => ({ manifestPath: null }),
  readPluginDirSnapshotForDiscovery: () => ({ manifestPath: null }),
  invalidatePluginDirSnapshot: () => undefined,
}));

import {
  activatePlugin,
  awaitPluginRuntimeSettledAsync,
  clearPluginRuntimeActivations,
  deactivatePlugin,
} from '../pluginRuntimeController';

/** 临时插件目录 */
let pluginDir: string;
/** 主入口模块路径 */
let entryFile: string;

beforeEach(() => {
  jest.clearAllMocks();
  clearPluginRuntimeActivations();
  pluginDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-runtime-bundle-rows-'));
  entryFile = path.join(pluginDir, 'lib', 'index.js');
  fs.mkdirSync(path.dirname(entryFile), { recursive: true });
  fs.writeFileSync(entryFile, 'export const name = "demo";\n', 'utf8');
  mockGetRootCtx.mockReturnValue({});
  mockConvertManifest.mockReturnValue({
    format: 'dsh-bundle',
    packageName: 'demo',
    version: '1.0.0',
    entryModule: './lib/index.js',
    contributions: { skillsDir: null },
    originFields: {},
  });
  mockResolveEntry.mockReturnValue(entryFile);
  mockReadEntryRowConfig.mockReturnValue(null);
  mockCollectBundleRows.mockReturnValue({
    rows: [
      { id: 'feature-a', name: path.join(pluginDir, 'lib', 'a.js') },
      { id: 'feature-b', name: path.join(pluginDir, 'lib', 'b.js') },
      { id: 'broken', name: path.join(pluginDir, 'lib', 'missing.js') },
    ],
    dedupedEntryRowIds: ['main'],
    unresolved: [],
  });
  mockMountPluginBundleRows.mockResolvedValue({
    created: ['feature-a', 'feature-b'],
    failed: [{ id: 'broken', reason: 'module not found' }],
  });
});

afterEach(() => {
  jest.restoreAllMocks();
  fs.rmSync(pluginDir, { recursive: true, force: true });
});

describe('bundle 子行实际挂载跟踪', () => {
  it('只记录实际挂载成功的 created 行，停用时单次回收且不重复 remove', async () => {
    expect(activatePlugin({ installDir: pluginDir, scope: 'user' }).ok).toBe(true);
    await awaitPluginRuntimeSettledAsync();

    expect(mockMountPluginBundleRows).toHaveBeenCalledWith(pluginDir, entryFile);
    expect(deactivatePlugin(pluginDir)).toBe(true);
    await awaitPluginRuntimeSettledAsync();

    // info 失败行未挂载不进入回收集合；不再按当前 patch 二次卸载
    expect(mockUnmountPluginBundleRows).not.toHaveBeenCalled();
    expect(mockUnmountBundleRows).toHaveBeenCalledTimes(1);
    const [, ids] = mockUnmountBundleRows.mock.calls[0] as unknown as [unknown, string[]];
    expect(ids).toEqual(['feature-a', 'feature-b']);
  });

  it('挂载全部失败时停用不触发卸载调用', async () => {
    mockMountPluginBundleRows.mockResolvedValue({
      created: [],
      failed: [
        { id: 'feature-a', reason: 'mount failed' },
        { id: 'feature-b', reason: 'mount failed' },
      ],
    });
    expect(activatePlugin({ installDir: pluginDir, scope: 'user' }).ok).toBe(true);
    await awaitPluginRuntimeSettledAsync();

    expect(deactivatePlugin(pluginDir)).toBe(true);
    await awaitPluginRuntimeSettledAsync();

    expect(mockUnmountPluginBundleRows).not.toHaveBeenCalled();
    expect(mockUnmountBundleRows).not.toHaveBeenCalled();
  });
});
