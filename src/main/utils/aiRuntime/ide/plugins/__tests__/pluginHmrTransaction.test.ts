/**
 * @jest-environment node
 */
/**
 * pluginHmrTransaction 测试 — 串行事务、成功重载刷缓存与失败回滚。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** 运行时控制器替身记录 */
const mockReloadPluginInPlace = jest.fn();
const mockDeactivatePluginInPlace = jest.fn(async () => true);
const mockRestoreSnapshot = jest.fn();
const mockNotifyChanged = jest.fn();
const mockGetPluginActivation = jest.fn();
const mockListPluginActivations = jest.fn();
const mockRememberBundleRowIds = jest.fn();

jest.mock('../pluginRuntimeController', () => ({
  reloadPluginInPlace: (...args: unknown[]) => mockReloadPluginInPlace(...args),
  deactivatePluginInPlace: (...args: unknown[]) => mockDeactivatePluginInPlace(...(args as [])),
  restorePluginActivationSnapshot: (...args: unknown[]) => mockRestoreSnapshot(...args),
  notifyPluginClientEntriesChanged: () => mockNotifyChanged(),
  getPluginActivation: (...args: unknown[]) => mockGetPluginActivation(...args),
  listPluginActivations: () => mockListPluginActivations(),
  rememberPluginBundleRowIds: (...args: unknown[]) => mockRememberBundleRowIds(...(args as [])),
  enqueueCordisSync: (_name: string, task: () => Promise<unknown>) => task(),
}));

jest.mock('../cordis/cordisActivation', () => ({
  listCordisActivations: () => [],
}));

const mockGetActivationRecord = jest.fn();
const mockSetActivationRecord = jest.fn();
jest.mock('../cordis/cordisActivationRegistry', () => ({
  getActivationRecord: (...args: unknown[]) => mockGetActivationRecord(...args),
  setActivationRecord: (...args: unknown[]) => mockSetActivationRecord(...(args as [])),
}));

const mockInsertPlugin = jest.fn();
const mockReadPluginExports = jest.fn();
jest.mock('../cordis/cordisRuntime', () => ({
  insertPlugin: (...args: unknown[]) => mockInsertPlugin(...(args as [])),
  readPluginExports: (...args: unknown[]) => mockReadPluginExports(...(args as [])),
}));

const mockReadPluginConfig = jest.fn();
const mockPersistPluginConfig = jest.fn();
const mockRegisterSchema = jest.fn();
jest.mock('../cordis/pluginConfigStore', () => ({
  readPluginConfig: (...args: unknown[]) => mockReadPluginConfig(...args),
  persistPluginConfig: (...args: unknown[]) => mockPersistPluginConfig(...(args as [])),
  registerPluginConfigSchema: (...args: unknown[]) => mockRegisterSchema(...(args as [])),
}));

const mockPrepareReload = jest.fn();
jest.mock('../cordis/cordisModuleReload', () => ({
  prepareCordisModuleReload: (...args: unknown[]) => mockPrepareReload(...args),
}));

const mockGetRegistry = jest.fn();
jest.mock('../cordis/pluginClientModuleRegistry', () => ({
  getPluginClientModuleRegistry: () => mockGetRegistry(),
}));

const mockCollectBundleRows = jest.fn();
const mockMountPluginBundleRows = jest.fn();
jest.mock('../pluginBundleRowsMount', () => ({
  collectPluginBundleRows: (...args: unknown[]) => mockCollectBundleRows(...args),
  mountPluginBundleRows: (...args: unknown[]) => mockMountPluginBundleRows(...(args as [])),
}));

const mockIsRecognized = jest.fn();
jest.mock('../pluginFs', () => ({
  isRecognizedPluginDirectorySync: (...args: unknown[]) => mockIsRecognized(...args),
}));

const mockConvertManifest = jest.fn();
jest.mock('../cordis/pluginManifestConvert', () => ({
  convertPluginManifest: (...args: unknown[]) => mockConvertManifest(...args),
}));

const mockResolveEntry = jest.fn();
jest.mock('../pluginEntryResolve', () => ({
  resolvePluginEntryModulePath: (...args: unknown[]) => mockResolveEntry(...args),
}));

const mockInvalidateRuntime = jest.fn();
jest.mock('../pluginRuntimeService', () => ({
  invalidatePluginRuntimeCache: () => mockInvalidateRuntime(),
}));

const mockInvalidateSnapshot = jest.fn();
jest.mock('../pluginDirSnapshot', () => ({
  invalidatePluginDirSnapshot: (...args: unknown[]) => mockInvalidateSnapshot(...args),
}));

const mockBumpDiscovery = jest.fn();
jest.mock('../pluginDiscoveryVersion', () => ({
  bumpPluginDiscoveryVersion: () => mockBumpDiscovery(),
}));

import { runPluginHmrBatchQueued } from '../pluginHmrTransaction';

/** 临时插件目录 */
let pluginDir: string;
/** 事务替身 */
let mockTx: { commit: jest.Mock; rollback: jest.Mock };

beforeEach(() => {
  jest.clearAllMocks();
  pluginDir = fs.mkdtempSync(path.join(os.tmpdir(), 'plugin-hmr-tx-'));
  mockTx = { commit: jest.fn(), rollback: jest.fn() };
  mockPrepareReload.mockReturnValue({
    affectedPaths: [],
    affectedEntries: [],
    commit: mockTx.commit,
    rollback: mockTx.rollback,
  });
  mockIsRecognized.mockReturnValue(true);
  mockConvertManifest.mockReturnValue({
    format: 'dsh-bundle',
    packageName: 'demo',
    version: '1.0.0',
    entryModule: './lib/index.js',
    contributions: { skillsDir: null },
    originFields: {},
  });
  mockResolveEntry.mockReturnValue(path.join(pluginDir, 'lib', 'index.js'));
  mockCollectBundleRows.mockReturnValue({ rows: [], dedupedEntryRowIds: [], unresolved: [] });
  mockReadPluginConfig.mockReturnValue({});
  mockGetPluginActivation.mockReturnValue({ installDir: path.resolve(pluginDir), scope: 'user' });
  mockGetActivationRecord.mockReturnValue(undefined);
  mockListPluginActivations.mockReturnValue([{ installDir: pluginDir, scope: 'user' }]);
  mockReloadPluginInPlace.mockResolvedValue({ ok: true, activation: {} });
  mockInsertPlugin.mockResolvedValue({ active: true });
  mockReadPluginExports.mockReturnValue(undefined);
  mockGetRegistry.mockReturnValue(undefined);
});

afterEach(() => {
  fs.rmSync(pluginDir, { recursive: true, force: true });
});

describe('成功重载', () => {
  it('受影响插件就地重载、提交模块事务并刷新缓存与广播', async () => {
    const changedFile = path.join(pluginDir, 'cordis.patch.yml');
    const invalidateScan = jest.fn();
    await runPluginHmrBatchQueued([changedFile], { roots: [path.dirname(pluginDir)], invalidateScanCache: invalidateScan });

    expect(mockReloadPluginInPlace).toHaveBeenCalledWith({ installDir: path.resolve(pluginDir), scope: 'user' });
    expect(mockTx.commit).toHaveBeenCalledTimes(1);
    expect(mockTx.rollback).not.toHaveBeenCalled();
    expect(mockInvalidateSnapshot).toHaveBeenCalledWith(path.resolve(pluginDir));
    expect(mockBumpDiscovery).toHaveBeenCalledTimes(1);
    expect(mockInvalidateRuntime).toHaveBeenCalledTimes(1);
    expect(invalidateScan).toHaveBeenCalledTimes(1);
    expect(mockNotifyChanged).toHaveBeenCalledTimes(1);
  });

  it('宿主 node_modules 包行路径不进入重载事务入口集合', async () => {
    const hostEntry = path.join(os.tmpdir(), 'external-host-pkg', 'lib', 'index.js');
    mockCollectBundleRows.mockReturnValue({
      rows: [
        { id: 'host-row', name: hostEntry },
        { id: 'local-row', name: path.join(pluginDir, 'lib', 'feature.js') },
      ],
      dedupedEntryRowIds: [],
      unresolved: [],
    });
    await runPluginHmrBatchQueued([path.join(pluginDir, 'cordis.patch.yml')], { roots: [path.dirname(pluginDir)] });
    expect(mockPrepareReload).toHaveBeenCalledTimes(1);
    const [modulePaths, entryPaths] = mockPrepareReload.mock.calls[0] as unknown as [string[], string[]];
    expect(entryPaths).toContain(path.join(pluginDir, 'lib', 'index.js'));
    expect(entryPaths).toContain(path.join(pluginDir, 'lib', 'feature.js'));
    expect(entryPaths).not.toContain(hostEntry);
    expect(modulePaths).not.toContain(hostEntry);
  });

  it('无关文件的批次不执行任何重载或刷新', async () => {
    await runPluginHmrBatchQueued([path.join(os.tmpdir(), 'other-project', 'a.ts')], { roots: [pluginDir] });
    expect(mockReloadPluginInPlace).not.toHaveBeenCalled();
    expect(mockBumpDiscovery).not.toHaveBeenCalled();
    expect(mockNotifyChanged).not.toHaveBeenCalled();
  });

  it('插件目录内数据/日志文件变化不触发整插件重载', async () => {
    await runPluginHmrBatchQueued(
      [
        path.join(pluginDir, 'runtime', 'state.json'),
        path.join(pluginDir, 'runtime', 'debug.log'),
        path.join(pluginDir, 'README.md'),
      ],
      { roots: [path.dirname(pluginDir)] },
    );
    expect(mockReloadPluginInPlace).not.toHaveBeenCalled();
    expect(mockPrepareReload).not.toHaveBeenCalled();
  });

  it('插件源码文件变化不触发自动重载（模块 HMR 默认关闭）', async () => {
    await runPluginHmrBatchQueued([path.join(pluginDir, 'lib', 'index.js')], {
      roots: [path.dirname(pluginDir)],
    });
    expect(mockReloadPluginInPlace).not.toHaveBeenCalled();
    expect(mockPrepareReload).not.toHaveBeenCalled();
  });

  it('插件目录删除时停用插件并刷新缓存', async () => {
    mockIsRecognized.mockReturnValue(false);
    await runPluginHmrBatchQueued([path.join(pluginDir, 'package.json')], { roots: [path.dirname(pluginDir)] });
    expect(mockDeactivatePluginInPlace).toHaveBeenCalledWith(path.resolve(pluginDir));
    expect(mockReloadPluginInPlace).not.toHaveBeenCalled();
    expect(mockBumpDiscovery).toHaveBeenCalledTimes(1);
    expect(mockNotifyChanged).toHaveBeenCalledTimes(1);
  });
});

describe('失败回滚', () => {
  it('就地重载失败时回滚模块事务并恢复旧激活/配置', async () => {
    const previousRuntime = { installDir: path.resolve(pluginDir), scope: 'user', contribution: {}, settingIds: [], activatedAt: 1 };
    const previousCordis = {
      pluginId: 'demo',
      modulePath: new URL(`file://${path.resolve(pluginDir, 'lib', 'index.js').replace(/\\/g, '/')}`).href,
      config: { a: 1 },
    };
    mockGetPluginActivation.mockReturnValue(previousRuntime);
    mockGetActivationRecord.mockReturnValue(previousCordis);
    // info 第一次读取为旧配置快照，回滚对比时读到重载期间写入的新值
    mockReadPluginConfig.mockReturnValueOnce({ a: 1 }).mockReturnValue({ a: 2 });
    mockReloadPluginInPlace.mockResolvedValue({ ok: false, error: 'broken' });
    mockMountPluginBundleRows.mockResolvedValue({
      created: ['rollback-feature'],
      failed: [{ id: 'rollback-broken', reason: 'module not found' }],
    });
    mockCollectBundleRows.mockReturnValue({
      rows: [
        { id: 'rollback-feature', name: path.join(pluginDir, 'lib', 'feature.js') },
        { id: 'rollback-broken', name: path.join(pluginDir, 'lib', 'missing.js') },
      ],
      dedupedEntryRowIds: ['main'],
      unresolved: [],
    });

    await runPluginHmrBatchQueued([path.join(pluginDir, 'cordis.patch.yml')], { roots: [path.dirname(pluginDir)] });

    expect(mockTx.rollback).toHaveBeenCalledTimes(1);
    expect(mockTx.commit).not.toHaveBeenCalled();
    expect(mockSetActivationRecord).toHaveBeenCalledWith(path.resolve(pluginDir), previousCordis);
    expect(mockInsertPlugin).toHaveBeenCalledWith({
      id: 'demo',
      modulePath: previousCordis.modulePath,
      config: previousCordis.config,
      enabled: true,
    });
    expect(mockMountPluginBundleRows).toHaveBeenCalled();
    // info 回滚记录实际挂载成功的子行，失败行不进入后续回收集合
    expect(mockRememberBundleRowIds).toHaveBeenCalledWith(path.resolve(pluginDir), ['rollback-feature']);
    expect(mockRestoreSnapshot).toHaveBeenCalledWith(
      path.resolve(pluginDir),
      previousRuntime,
      'broken',
    );
    // info 配置值在重载失败期间变化时恢复旧配置
    expect(mockPersistPluginConfig).toHaveBeenCalledWith(path.resolve(pluginDir), { a: 1 });
  });

  it('回滚恢复失败不抛出且不影响批次收敛', async () => {
    mockReloadPluginInPlace.mockResolvedValue({ ok: false, error: 'broken' });
    mockGetActivationRecord.mockReturnValue({
      pluginId: 'demo',
      modulePath: 'file:///tmp/demo.js',
      config: {},
    });
    mockInsertPlugin.mockRejectedValue(new Error('restore failed'));

    await expect(
      runPluginHmrBatchQueued([path.join(pluginDir, 'cordis.patch.yml')], { roots: [path.dirname(pluginDir)] }),
    ).resolves.toBeUndefined();
    expect(mockTx.rollback).toHaveBeenCalledTimes(1);
    expect(mockNotifyChanged).not.toHaveBeenCalled();
  });
});
