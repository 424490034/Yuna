/**
 * 本地 LLM 主进程编排服务测试：初始化、选择/回滚、管理转发、订阅广播与释放。
 *
 * @jest-environment node
 */

import {
  LOCAL_LLM_IPC_CHANNELS,
  type LocalLlmFault,
  type LocalLlmResult,
  type LocalLlmSnapshot,
  type ResolvedLocalLlmModule,
} from '../../../../shared/localLlm/contracts';
import type { LocalLlmConfigStore } from '../LocalLlmConfigStore';
import type { LocalLlmDiagnostics } from '../LocalLlmDiagnostics';
import type { LocalLlmProviderAdapter } from '../LocalLlmProviderAdapter';
import {
  createLocalLlmService,
  LocalLlmService,
  type LocalLlmServiceSupervisor,
  type LocalLlmSubscriberTarget,
} from '../LocalLlmService';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';

// 构造最小快照
function createSnapshot(revision = 1): LocalLlmSnapshot {
  return {
    revision,
    updatedAt: '2026-12-19T00:00:00.000Z',
    managerState: 'ready',
    configured: true,
    module: null,
    capabilities: null,
    models: [],
    instances: [],
    activities: [],
    userMessage: null,
    canSelectModule: true,
    canScanModels: true,
  };
}

// 构造已解析模块测试夹具
function createResolvedModule(moduleId: string): ResolvedLocalLlmModule {
  return {
    selection: { kind: 'folder', path: `C:\\modules\\${moduleId}` },
    moduleRoot: `C:\\modules\\${moduleId}`,
    manifestPath: `C:\\modules\\${moduleId}\\local-llm-module.json`,
    manifestSha256: 'a'.repeat(64),
    manifest: {
      kind: 'yuna-local-llm-module',
      schemaVersion: 1,
      moduleId,
      moduleVersion: '1.0.0',
      hostProtocol: { min: 1, max: 1 },
      platform: 'win32',
      arch: 'x64',
      entrypoint: 'bin/engine.exe',
      files: [],
      dataLayout: { modelsDir: 'models', logsDir: 'logs' },
    },
    entrypointPath: `C:\\modules\\${moduleId}\\bin\\engine.exe`,
    keyId: 'test-key',
  } as ResolvedLocalLlmModule;
}

// 监督器训练替身
interface SupervisorFake extends LocalLlmServiceSupervisor {
  // 对外发布快照
  publish(snapshot: LocalLlmSnapshot): void;
  // 加载实例的 mock
  loadInstance: jest.Mock;
  // 刷新实例的 mock
  refreshInstances: jest.Mock;
  // 扫描模型的 mock
  scanModels: jest.Mock;
  // 卸载实例的 mock
  unloadInstance: jest.Mock;
  // 首次启动的 mock
  start: jest.Mock;
  // 切换模块的 mock
  switchModule: jest.Mock;
  // 重置监督器的 mock
  reset: jest.Mock;
  // 停止监督器的 mock
  stop: jest.Mock;
}

// 创建监督器替身
function createSupervisorFake(): SupervisorFake {
  // 当前快照
  let snapshot = createSnapshot();
  // 订阅者
  const listeners = new Set<(value: LocalLlmSnapshot) => void>();
  return {
    getSnapshot: () => snapshot,
    getHttpClient: () => null,
    loadInstance: jest.fn(async () => ({ snapshot, fault: null })),
    refreshInstances: jest.fn(async () => ({ snapshot, fault: null })),
    scanModels: jest.fn(async () => ({ snapshot, fault: null })),
    unloadInstance: jest.fn(async () => ({ snapshot, fault: null })),
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    start: jest.fn(async () => ({ snapshot, fault: null })),
    switchModule: jest.fn(async () => ({ snapshot, fault: null })),
    reset: jest.fn(async () => ({ snapshot, fault: null })),
    stop: jest.fn(async () => undefined),
    getLastFault: () => null,
    publish(next) {
      snapshot = next;
      for (const listener of [...listeners]) {
        listener(next);
      }
    },
  };
}

// 测试夹具集合
function createHarness(options: {
  activeModule?: ResolvedLocalLlmModule | null;
  resolveResult?: (selection: unknown) => Promise<LocalLlmResult<ResolvedLocalLlmModule>>;
  saveResult?: LocalLlmResult<null>;
  startFault?: LocalLlmFault | null;
} = {}) {
  // 当前持久化配置
  let stored: { activeModule: { selection: ResolvedLocalLlmModule['selection'] } | null } = {
    activeModule: options.activeModule
      ? { selection: options.activeModule.selection }
      : null,
  };
  const configStore = {
    filePath: 'C:\\userData\\local-llm\\config.json',
    load: jest.fn(async () => ({
      version: 1,
      activeModule: stored.activeModule,
      backend: 'cpu',
      downloadedVersion: null,
    })),
    saveActiveModule: jest.fn(async (input: { resolved: ResolvedLocalLlmModule }) => {
      if (options.saveResult && !options.saveResult.ok) {
        return options.saveResult;
      }
      stored = { activeModule: { selection: input.resolved.selection } };
      return { ok: true as const, value: null };
    }),
    clearActiveModule: jest.fn(async () => {
      stored = { activeModule: null };
      return { ok: true as const, value: null };
    }),
  };
  const diagnostics = { recordFault: jest.fn(async () => undefined) };
  const supervisor = createSupervisorFake();
  if (options.startFault) {
    supervisor.start.mockResolvedValue({ snapshot: createSnapshot(), fault: options.startFault });
  }
  const adapter = {
    dispose: jest.fn(),
    getModelCatalog: () => [],
  };
  const resolveModule = jest.fn(
    options.resolveResult ??
      (async () => ({
        ok: true as const,
        value: options.activeModule ?? createResolvedModule('model.current'),
      })),
  );
  const service = new LocalLlmService({
    configStore: configStore as unknown as LocalLlmConfigStore,
    diagnostics: diagnostics as unknown as LocalLlmDiagnostics,
    supervisor,
    adapter: adapter as unknown as LocalLlmProviderAdapter,
    resolveModule,
  });
  return { service, configStore, diagnostics, supervisor, adapter, resolveModule, setStored: (v: typeof stored) => { stored = v; } };
}

describe('LocalLlmService', () => {
  it('初始化读取有效模块并启动监督器', async () => {
    const previous = createResolvedModule('model.prev');
    const harness = createHarness({ activeModule: previous });
    await harness.service.initialize();
    expect(harness.resolveModule).toHaveBeenCalledWith(previous.selection);
    expect(harness.supervisor.start).toHaveBeenCalledWith(previous);
    expect(harness.service.getSnapshot().revision).toBe(1);
  });

  it('初始化解析失败只记录诊断，不抛异常也不启动引擎', async () => {
    const previous = createResolvedModule('model.prev');
    const fault: LocalLlmFault = { code: 'module_selection_invalid', detail: null };
    const harness = createHarness({
      activeModule: previous,
      resolveResult: async () => ({ ok: false, fault }),
    });
    await expect(harness.service.initialize()).resolves.toBeUndefined();
    expect(harness.supervisor.start).not.toHaveBeenCalled();
    expect(harness.diagnostics.recordFault).toHaveBeenCalledWith(fault);
  });

  it('选择有效模块时保存配置并启动监督器', async () => {
    const next = createResolvedModule('model.next');
    const harness = createHarness({
      resolveResult: async () => ({ ok: true, value: next }),
    });
    const result = await harness.service.selectModule(next.selection);
    expect(result.fault).toBeNull();
    expect(harness.configStore.saveActiveModule).toHaveBeenCalledWith({ resolved: next });
    expect(harness.supervisor.start).toHaveBeenCalledWith(next);
  });

  it('解析失败时不覆盖旧配置也不切换引擎', async () => {
    const fault: LocalLlmFault = { code: 'module_manifest_signature_invalid', detail: null };
    const harness = createHarness({
      resolveResult: async () => ({ ok: false, fault }),
    });
    const result = await harness.service.selectModule({ kind: 'folder', path: 'C:\\bad' });
    expect(result.fault).toEqual(fault);
    expect(harness.configStore.saveActiveModule).not.toHaveBeenCalled();
    expect(harness.supervisor.start).not.toHaveBeenCalled();
    expect(harness.diagnostics.recordFault).toHaveBeenCalledWith(fault);
  });

  it('保存配置失败时不启动新模块', async () => {
    const next = createResolvedModule('model.next');
    const harness = createHarness({
      resolveResult: async () => ({ ok: true, value: next }),
      saveResult: { ok: false, fault: { code: 'config_write_failed', detail: null } },
    });
    const result = await harness.service.selectModule(next.selection);
    expect(result.fault?.code).toBe('config_write_failed');
    expect(harness.supervisor.start).not.toHaveBeenCalled();
  });

  it('启动失败时回滚到上一个有效模块配置', async () => {
    const previous = createResolvedModule('model.prev');
    const next = createResolvedModule('model.next');
    const startFault: LocalLlmFault = { code: 'process_spawn_failed', detail: null };
    const harness = createHarness({ activeModule: previous });
    await harness.service.initialize();
    harness.resolveModule.mockResolvedValue({ ok: true, value: next });
    harness.supervisor.start.mockResolvedValueOnce({
      snapshot: createSnapshot(),
      fault: startFault,
    });
    const result = await harness.service.selectModule(next.selection);
    expect(result.fault).toEqual(startFault);
    const lastSaveCall = harness.configStore.saveActiveModule.mock.calls.at(-1);
    expect(lastSaveCall?.[0]).toEqual({ resolved: previous });
  });

  it('清除模块先清空配置再重置监督器', async () => {
    const harness = createHarness();
    const result = await harness.service.clearModule();
    expect(result.fault).toBeNull();
    expect(harness.configStore.clearActiveModule).toHaveBeenCalledTimes(1);
    expect(harness.supervisor.reset).toHaveBeenCalledTimes(1);
  });

  it('扫描、加载、卸载参数正确转发给监督器', async () => {
    const harness = createHarness();
    await harness.service.scanModels({ force: true });
    expect(harness.supervisor.scanModels).toHaveBeenCalledWith({ force: true });
    await harness.service.loadInstance({ modelId: 'm1', preset: { threads: 4 } });
    expect(harness.supervisor.loadInstance).toHaveBeenCalledWith({
      modelId: 'm1',
      preset: { threads: 4 },
    });
    await harness.service.unloadInstance({ instanceId: 'i1', force: true });
    expect(harness.supervisor.unloadInstance).toHaveBeenCalledWith({
      instanceId: 'i1',
      force: true,
    });
  });

  it('显存不足时按空闲实例使用时间顺序卸载并重试加载', async () => {
    const harness = createHarness();
    const snapshot = createSnapshot(3);
    snapshot.instances = [
      {
        id: 'i-newer',
        modelId: 'm-old',
        state: 'idle',
        backend: 'cuda',
        progress: null,
        activeRequests: 0,
        queuedRequests: 0,
        loadedAt: '2026-12-19T00:00:00.000Z',
        lastUsedAt: '2026-12-19T00:02:00.000Z',
        canUnload: true,
      },
      {
        id: 'i-older',
        modelId: 'm-old',
        state: 'idle',
        backend: 'cuda',
        progress: null,
        activeRequests: 0,
        queuedRequests: 0,
        loadedAt: '2026-12-19T00:00:00.000Z',
        lastUsedAt: '2026-12-19T00:01:00.000Z',
        canUnload: true,
      },
    ];
    harness.supervisor.getSnapshot = () => snapshot;
    const insufficient: LocalLlmFault = { code: 'model_insufficient_memory', detail: null };
    harness.supervisor.loadInstance
      .mockResolvedValueOnce({ snapshot, fault: insufficient })
      .mockResolvedValueOnce({ snapshot, fault: insufficient })
      .mockResolvedValueOnce({ snapshot, fault: null });
    const result = await harness.service.loadInstance({ modelId: 'm-new', preset: {} });
    expect(result.fault).toBeNull();
    expect(harness.supervisor.unloadInstance.mock.calls.map((call) => call[0])).toEqual([
      { instanceId: 'i-older', force: false },
      { instanceId: 'i-newer', force: false },
    ]);
    // 第一次重试仍不足，继续卸载下一个空闲实例后再成功
    expect(harness.supervisor.loadInstance).toHaveBeenCalledTimes(3);
  });

  it('订阅快照去重广播，并在窗口销毁或释放时清理', async () => {
    const harness = createHarness();
    // 销毁回调捕获
    const destroyedListeners: Array<() => void> = [];
    const target: LocalLlmSubscriberTarget = {
      id: 7,
      send: jest.fn(),
      isDestroyed: () => false,
      once: (_event, listener) => {
        destroyedListeners.push(listener);
        return undefined;
      },
    };
    harness.service.subscribeSubscriber(target);
    harness.service.subscribeSubscriber(target);
    expect(harness.service.getSubscriberCount()).toBe(1);
    const snapshot = createSnapshot(2);
    harness.supervisor.publish(snapshot);
    expect(target.send).toHaveBeenCalledTimes(1);
    expect(target.send).toHaveBeenCalledWith(
      LOCAL_LLM_IPC_CHANNELS.snapshotChanged,
      snapshot,
    );
    // 触发窗口销毁自动退订
    destroyedListeners.forEach((listener) => listener());
    expect(harness.service.getSubscriberCount()).toBe(0);
    harness.supervisor.publish(createSnapshot(3));
    expect(target.send).toHaveBeenCalledTimes(1);
    // 退订后再次广播不再发送
    harness.service.subscribeSubscriber(target);
    harness.service.unsubscribeSubscriber(7);
    harness.supervisor.publish(createSnapshot(4));
    expect(target.send).toHaveBeenCalledTimes(1);
  });

  it('释放时退订监督器、释放适配器并停止引擎', async () => {
    const harness = createHarness();
    await harness.service.shutdown();
    expect(harness.adapter.dispose).toHaveBeenCalledTimes(1);
    expect(harness.supervisor.stop).toHaveBeenCalledTimes(1);
    // 释放后订阅不再登记
    const target: LocalLlmSubscriberTarget = {
      id: 8,
      send: jest.fn(),
      isDestroyed: () => false,
      once: jest.fn(),
    };
    harness.service.subscribeSubscriber(target);
    expect(harness.service.getSubscriberCount()).toBe(0);
  });

  it('传入受信分发清单时装配模块安装器，缺省不创建', async () => {
    const withoutDistribution = createLocalLlmService({
      userDataDir: path.join(os.tmpdir(), 'local-llm-no-dist'),
    });
    expect(withoutDistribution.getInstaller()).toBeNull();
    const withDistribution = createLocalLlmService({
      userDataDir: path.join(os.tmpdir(), 'local-llm-with-dist'),
      distribution: { schemaVersion: 1, entries: [] },
    });
    expect(withDistribution.getInstaller()).not.toBeNull();
    await withDistribution.shutdown();
  });

  it('实例处于过渡态时自动轮询刷新并在就绪后停止', async () => {
    jest.useFakeTimers();
    try {
      const harness = createHarness();
      const queuedSnapshot: LocalLlmSnapshot = {
        ...createSnapshot(2),
        instances: [
          {
            id: 'inst-1',
            modelId: 'model.a',
            state: 'queued',
            backend: 'cpu',
            progress: null,
            activeRequests: 0,
            queuedRequests: 0,
            loadedAt: null,
            lastUsedAt: null,
            canUnload: false,
          },
        ],
      };
      const readySnapshot: LocalLlmSnapshot = {
        ...createSnapshot(3),
        instances: [{ ...queuedSnapshot.instances[0], state: 'ready', canUnload: true }],
      };
      harness.supervisor.refreshInstances.mockImplementation(async () => {
        harness.supervisor.publish(readySnapshot);
        return { snapshot: readySnapshot, fault: null };
      });
      harness.supervisor.publish(queuedSnapshot);
      expect(harness.supervisor.refreshInstances).not.toHaveBeenCalled();
      await jest.advanceTimersByTimeAsync(500);
      expect(harness.supervisor.refreshInstances).toHaveBeenCalledTimes(1);
      await jest.advanceTimersByTimeAsync(1500);
      expect(harness.supervisor.refreshInstances).toHaveBeenCalledTimes(1);
      await harness.service.shutdown();
    } finally {
      jest.useRealTimers();
    }
  });

  it('切换 llama.cpp 构建目录后停止并重启当前引擎', async () => {
    const active = createResolvedModule('model.current');
    const harness = createHarness({ activeModule: active });
    await harness.service.initialize();
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'local-llm-build-'));
    try {
      harness.configStore.filePath = path.join(root, 'local-llm', 'config.json');
      const buildDir = path.join(root, 'llama-build');
      await fs.promises.mkdir(buildDir, { recursive: true });
      await fs.promises.writeFile(path.join(buildDir, 'llama-server.exe'), 'binary');
      const startsBefore = harness.supervisor.start.mock.calls.length;
      const result = await harness.service.setLlamaBuildDirectory(buildDir);
      expect(result).toEqual({ directory: buildDir, restartRequired: false });
      expect(harness.supervisor.stop).toHaveBeenCalled();
      expect(harness.supervisor.start.mock.calls.length).toBe(startsBefore + 1);
      expect(
        JSON.parse(
          await fs.promises.readFile(path.join(root, 'local-llm', 'llama-build.json'), 'utf8'),
        ),
      ).toEqual({ directory: buildDir });
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });

  it('加载固定构建的模型前切换引擎，无固定构建时回落到全局构建', async () => {
    const active = createResolvedModule('model.current');
    const harness = createHarness({ activeModule: active });
    await harness.service.initialize();
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'local-llm-model-build-'));
    try {
      harness.configStore.filePath = path.join(root, 'local-llm', 'config.json');
      const buildDir = path.join(root, 'build-a');
      await fs.promises.mkdir(buildDir, { recursive: true });
      await fs.promises.writeFile(path.join(buildDir, 'llama-server.exe'), 'binary');
      await harness.service.setModelBuildDirectory('model-pinned', buildDir);
      expect(harness.service.getModelBuildDirectory('model-pinned')).toBe(buildDir);
      const startsBefore = harness.supervisor.start.mock.calls.length;
      const loaded = await harness.service.loadInstance({ modelId: 'model-pinned', preset: {} });
      expect(loaded.fault).toBeNull();
      expect(harness.supervisor.stop).toHaveBeenCalled();
      expect(harness.supervisor.start.mock.calls.length).toBe(startsBefore + 1);
      expect(harness.supervisor.loadInstance).toHaveBeenCalledWith({
        modelId: 'model-pinned',
        preset: {},
      });
      await harness.service.loadInstance({ modelId: 'model-default', preset: {} });
      expect(harness.supervisor.start.mock.calls.length).toBe(startsBefore + 2);
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });
});
