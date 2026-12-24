/**
 * 控制器订阅生命周期、快照更新、防重与错误映射测试。
 */
import { act, renderHook, waitFor } from '@testing-library/react';
import { LOCAL_LLM_UNAVAILABLE_MESSAGE } from '../../../../../../../shared/localLlm/contracts';
import type { LocalLlmApi } from '../apis/localLlmApi';
import type { LocalLlmSnapshot } from '../../../../../../../shared/localLlm/contracts';
import { useLocalLlmController } from '../hooks/useLocalLlmController';
import { READY_SNAPSHOT, UNAVAILABLE_SNAPSHOT } from './helpers/localLlmTestUtils';

// 构造可追踪的数据访问桩
function createApi(overrides: Partial<LocalLlmApi> = {}): LocalLlmApi {
  return {
    onSnapshotChanged: jest.fn(() => () => undefined),
    subscribe: jest.fn(async () => undefined),
    unsubscribe: jest.fn(async () => undefined),
    requestSnapshot: jest.fn(async () => READY_SNAPSHOT),
    pickModule: jest.fn(async () => null),
    pickDatasetInputFile: jest.fn(async () => null),
    readSnapshot: jest.fn(async () => READY_SNAPSHOT),
    selectModule: jest.fn(async () => READY_SNAPSHOT),
    clearModule: jest.fn(async () => READY_SNAPSHOT),
    scanModels: jest.fn(async () => READY_SNAPSHOT),
    loadInstance: jest.fn(async () => READY_SNAPSHOT),
    unloadInstance: jest.fn(async () => READY_SNAPSHOT),
    listInstallableModules: jest.fn(async () => []),
    installModule: jest.fn(async () => READY_SNAPSHOT),
    networkProbe: jest.fn(async () => ({ sources: [], suggestedModelOrder: ['huggingface', 'hf-mirror'] as Array<'huggingface' | 'hf-mirror'>, checkedAt: '' })),
    networkOrder: jest.fn(async () => ({ order: 'auto' as const })),
    cacheScan: jest.fn(async () => ({ modelsDir: null, items: [], totalBytes: 0 })),
    cacheClean: jest.fn(async () => ({ removed: [], freedBytes: 0, failed: [] })),
    modelscopeSearch: jest.fn(async () => []),
    modelscopeFiles: jest.fn(async () => []),
    modelsImport: jest.fn(async () => ({ canceled: true })),
    monitorSample: jest.fn(async () => ({ sampledAt: 0, contextBudgetTokens: null, ttftStats: { avgMs: 0, samples: 0 }, gpuHistory: [], gpu: { available: false, error: null, gpus: [] }, instances: [], recentRequests: [] })),
    diagnoseLastFault: jest.fn(async () => ({ hasFault: false, faultCode: null, diagnosis: null })),
    discoverResolve: jest.fn(async () => ({ resolved: false })),
    visionResolveRepo: jest.fn(async () => ({ repoId: '', source: 'modelscope' as const, mainFile: null, mmprojFile: null })),
    visionPickMedia: jest.fn(async () => ({ canceled: true })),
    visionExtractFrames: jest.fn(async () => ({ videoPath: '', videoName: '', durationSec: 0, frames: [] })),
    visionChat: jest.fn(async () => ({ ok: false, error: 'mock' })),
    visionGatewayStatus: jest.fn(async () => ({ running: false, port: null, url: null, stdioScriptPath: '', httpConfig: '', stdioConfig: '', skillInstalled: false, tools: [] })),
    visionGatewayStart: jest.fn(async () => ({ running: true, port: 19321, url: 'http://127.0.0.1:19321/mcp', stdioScriptPath: '', httpConfig: '', stdioConfig: '', skillInstalled: false, tools: [] })),
    visionGatewayStop: jest.fn(async () => ({ running: false, port: null, url: null, stdioScriptPath: '', httpConfig: '', stdioConfig: '', skillInstalled: false, tools: [] })),
    visionSkillInstall: jest.fn(async () => ({ ok: false, action: 'install', error: 'mock' })),
    listDownloads: jest.fn(async () => []),
    pauseDownload: jest.fn(),
    resumeDownload: jest.fn(),
    estimateMemory: jest.fn(async () => ({
      backend: 'cuda' as const,
      totalBytes: 1024,
      vramBytes: 1024,
      ramBytes: 0,
      memoryBudgetBytes: 2048,
      fits: true,
    })),
    readLogTail: jest.fn(async () => ({ file: null, lines: [] })),
    readGatewayRequestLog: jest.fn(async () => []),
    discoverModels: jest.fn(async () => []),
    discoverModelFiles: jest.fn(async () => []),
    startDiscoverDownload: jest.fn(),
    getDiscoverDownloadStatus: jest.fn(),
    cancelDiscoverDownload: jest.fn(),
    checkModelUpdates: jest.fn(async () => ({ checkedAt: 0, notices: [] })),
    benchmarkModel: jest.fn(),
    autoGpuLayers: jest.fn(async () => ({ gpuLayers: null, probes: 0 })),
    quantizeModel: jest.fn(),
    getQuantizeStatus: jest.fn(),
    cancelQuantize: jest.fn(),
    generateImatrix: jest.fn(),
    getImatrixStatus: jest.fn(),
    cancelImatrix: jest.fn(),
    convertHfToGguf: jest.fn(),
    getHfConvertStatus: jest.fn(),
    cancelHfConvert: jest.fn(),
    getLlamaBuild: jest.fn(async () => ({ directory: null, restartRequired: false })),
    setLlamaBuild: jest.fn(async () => ({ directory: null, restartRequired: true })),
    getModelBuild: jest.fn(async (modelId: string) => ({ modelId, directory: null })),
    setModelBuild: jest.fn(async (modelId: string) => ({ modelId, directory: null })),
    startGpuSweep: jest.fn(),
    getGpuSweepStatus: jest.fn(),
    convertLoraToGguf: jest.fn(),
    getLoraConvertStatus: jest.fn(),
    cancelLoraConvert: jest.fn(),
    getModeDefaults: jest.fn(async () => ({})),
    setModeDefaults: jest.fn(async () => null),
    adventureList: jest.fn(async () => []),
    adventureGet: jest.fn(),
    adventureCreate: jest.fn(),
    adventureUpdateSetup: jest.fn(),
    adventureSetCurrent: jest.fn(),
    adventureEdit: jest.fn(),
    adventureDelete: jest.fn(async () => undefined),
    adventureDeleteBranch: jest.fn(),
    adventurePlay: jest.fn(),
    adventureRetry: jest.fn(),
    adventureJobs: jest.fn(async () => []),
    adventureAbort: jest.fn(async () => undefined),
    adventureDismiss: jest.fn(async () => undefined),
    adventureStarters: jest.fn(async () => []),
    adventureModels: jest.fn(async () => []),
    adventureExport: jest.fn(),
    buildUpdateCheck: jest.fn(),
    buildUpdateStatus: jest.fn(async () => ({
      running: false,
      step: '',
      outcome: null,
      log: [],
      records: [],
    })),
    buildUpdateStart: jest.fn(),
    buildUpdateCancel: jest.fn(async () => undefined),
    buildUpdateSwitch: jest.fn(async () => ({ ok: true })),
    buildUpdateCleanupList: jest.fn(async () => []),
    buildUpdateCleanup: jest.fn(async () => ({ removed: [], failed: [] })),
    writingList: jest.fn(async () => []),
    writingGet: jest.fn(),
    writingCreate: jest.fn(),
    writingUpdate: jest.fn(),
    writingSaveOutline: jest.fn(),
    writingSaveScene: jest.fn(async () => ({ ok: true, saved: true })),
    writingDelete: jest.fn(async () => undefined),
    writingStart: jest.fn(),
    writingJobs: jest.fn(async () => []),
    writingAbort: jest.fn(async () => undefined),
    writingDismiss: jest.fn(async () => undefined),
    writingBibleList: jest.fn(async () => []),
    writingBibleCreate: jest.fn(),
    writingBibleSave: jest.fn(),
    writingBibleDelete: jest.fn(async () => undefined),
    writingStateList: jest.fn(async () => []),
    writingStateAdd: jest.fn(),
    writingStateEnd: jest.fn(async () => undefined),
    writingStateDelete: jest.fn(async () => undefined),
    writingStateUpdateSuggest: jest.fn(async () => []),
    writingCheck: jest.fn(),
    writingChecks: jest.fn(async () => ({})),
    writingCheckDismiss: jest.fn(async () => null),
    writingHistoryList: jest.fn(async () => []),
    writingHistoryRead: jest.fn(async () => ''),
    writingHistoryRestore: jest.fn(async () => ''),
    writingGuidedGet: jest.fn(),
    writingGuidedSave: jest.fn(),
    writingGuidedPlanChapters: jest.fn(async () => []),
    writingGuidedPlanActs: jest.fn(async () => []),
    writingGuidedPlanScenes: jest.fn(async () => []),
    writingTrashList: jest.fn(async () => []),
    writingTrashRestore: jest.fn(),
    writingTrashPurge: jest.fn(async () => undefined),
    writingStyleSave: jest.fn(async () => ''),
    writingInterview: jest.fn(async () => ''),
    writingExport: jest.fn(async () => ({ path: '', words: 0 })),
    datasetList: jest.fn(async () => []),
    datasetGet: jest.fn(),
    datasetCreate: jest.fn(),
    datasetStart: jest.fn(),
    datasetStop: jest.fn(async () => undefined),
    datasetMark: jest.fn(),
    datasetRetry: jest.fn(),
    datasetDelete: jest.fn(async () => undefined),
    datasetExport: jest.fn(),
    webSettingsGet: jest.fn(async () => ({ enabled: false, provider: 'duckduckgo' as const, searxngUrl: '', allowLocal: false, braveKey: '' })),
    documentPickText: jest.fn(async () => ({ ok: false })),
    visionClientConfigInstall: jest.fn(async () => ({ ok: false })),
    webSettingsSave: jest.fn(),
    promptsList: jest.fn(async () => []),
    promptsSave: jest.fn(),
    promptsDelete: jest.fn(),
    promptsUsed: jest.fn(async () => undefined),
    promptsImport: jest.fn(),
    promptsExport: jest.fn(),
    judgeStart: jest.fn(),
    judgeStop: jest.fn(async () => undefined),
    judgeActive: jest.fn(async () => []),
    judgeVerdicts: jest.fn(async () => []),
    wbenchList: jest.fn(async () => []),
    wbenchGet: jest.fn(),
    wbenchSave: jest.fn(),
    wbenchDelete: jest.fn(async () => undefined),
    wbenchPrompts: jest.fn(async () => []),
    wbenchSavePrompts: jest.fn(),
    wbenchStart: jest.fn(),
    wbenchStop: jest.fn(async () => undefined),
    apiServerStatus: jest.fn(async () => ({ running: false, port: null, address: null })),
    apiServerLogs: jest.fn(async () => []),
    apiServerSettingsGet: jest.fn(),
    apiServerSettingsSave: jest.fn(),
    apiServerStart: jest.fn(),
    apiServerStop: jest.fn(),
    cloudState: jest.fn(),
    cloudSetKey: jest.fn(),
    cloudCheckKey: jest.fn(),
    cloudCatalog: jest.fn(),
    cloudAddModel: jest.fn(),
    cloudUpdateModel: jest.fn(),
    cloudRemoveModel: jest.fn(),
    cloudSetOptions: jest.fn(),
    cloudChat: jest.fn(),
    voiceStatus: jest.fn(),
    voiceTranscribe: jest.fn(),
    voiceSpeak: jest.fn(),
    voiceStopSpeaking: jest.fn(async () => undefined),
    voiceGet: jest.fn(),
    voiceCancelGet: jest.fn(async () => undefined),
    voiceSettingsGet: jest.fn(),
    voiceSettingsSave: jest.fn(),
    ragList: jest.fn(async () => []),
    ragAdd: jest.fn(),
    ragRemove: jest.fn(async () => undefined),
    ragReindex: jest.fn(async () => undefined),
    ragSearch: jest.fn(),
    ragSettingsGet: jest.fn(),
    ragSettingsSave: jest.fn(),
    readPdf: jest.fn(),
    pythonSettingsGet: jest.fn(),
    pythonSettingsSave: jest.fn(),
    pythonRun: jest.fn(),
    phoneStatus: jest.fn(),
    phoneSetEnabled: jest.fn(),
    phonePairing: jest.fn(),
    phoneNewToken: jest.fn(),
    phoneDisconnect: jest.fn(async () => undefined),
    vastStatus: jest.fn(),
    vastSetKey: jest.fn(),
    vastOffers: jest.fn(),
    vastInstances: jest.fn(async () => []),
    vastInstanceAction: jest.fn(async () => undefined),
    vastMachines: jest.fn(),
    vastMarkMachine: jest.fn(),
    vastUnmarkMachine: jest.fn(),
    vastRent: jest.fn(),
    vastRentals: jest.fn(async () => ({ app: [], attached: [] })),
    vastAttach: jest.fn(),
    vastDetach: jest.fn(),
    remoteProbe: jest.fn(),
    remoteForgetHostkey: jest.fn(),
    remoteOpsStart: jest.fn(),
    remoteTunnelOpen: jest.fn(),
    remoteTunnelClose: jest.fn(),
    remoteTunnelList: jest.fn(async () => []),
    remoteModelFiles: jest.fn(async () => ({ files: [] })),
    remoteOpsStatus: jest.fn(async () => ({
      running: false,
      kind: null,
      instanceId: null,
      lines: [],
      error: null,
      finishedAt: null,
    })),
    writingRecordsInfo: jest.fn(),
    writingRecordsExport: jest.fn(),
    writingRecordsClear: jest.fn(async () => undefined),
    officeRead: jest.fn(),
    writingAssist: jest.fn(),
    reTools: jest.fn(async () => []),
    reSessions: jest.fn(async () => []),
    reSessionGet: jest.fn(async () => null),
    reSessionCreate: jest.fn(),
    reSessionDelete: jest.fn(async () => undefined),
    reTurn: jest.fn(),
    reSessionUpdate: jest.fn(),
    reTraces: jest.fn(async () => []),
    reOverview: jest.fn(async () => ({
      object: 'local-llm.re.overview' as const,
      sessions: [],
      counts: { total: 0, unrated: 0, solved: 0, partial: 0, failed: 0, clone: 0, toolRounds: 0 },
      models: [],
      recording: false,
    })),
    reTracesExport: jest.fn(async () => ({ path: '', count: 0 })),
    reBatchStart: jest.fn(),
    reBatchStop: jest.fn(async () => ({
      running: false,
      total: 0,
      done: 0,
      results: [],
      currentTaskIds: [],
      lanes: 1,
      stopping: true,
      error: null,
    })),
    reBatchStatus: jest.fn(async () => ({
      running: false,
      total: 0,
      done: 0,
      results: [],
    currentTaskIds: [],
    lanes: 1,
    stopping: false,
      error: null,
    })),
    reSettingsGet: jest.fn(async () => ({ kitDir: '', maxToolRounds: 12, modelId: '', skills: true, skillsDir: '' })),
    reSettingsSave: jest.fn(),
    rePracticeList: jest.fn(async () => ({ sets: [], tasks: [], error: null })),
    rePracticeGrade: jest.fn(),
    codingChat: jest.fn(async () => ({ text: '', sources: [] })),
    reChat: jest.fn(async () => ({ text: '' })),
    getLoadedPreset: jest.fn(async () => null),
    ...overrides,
  };
}

describe('useLocalLlmController', () => {
  it('启动时先订阅再主动拉取快照，卸载时移除监听并退订', async () => {
    const off = jest.fn();
    const api = createApi({ onSnapshotChanged: jest.fn(() => off) });
    const { result, unmount } = renderHook(() => useLocalLlmController(api));

    await waitFor(() => expect(result.current.booting).toBe(false));
    expect(api.onSnapshotChanged).toHaveBeenCalledTimes(1);
    expect(api.subscribe).toHaveBeenCalledTimes(1);
    expect(api.requestSnapshot).toHaveBeenCalledTimes(1);
    const subscribeOrder = (api.subscribe as jest.Mock).mock.invocationCallOrder[0];
    const requestOrder = (api.requestSnapshot as jest.Mock).mock.invocationCallOrder[0];
    expect(subscribeOrder).toBeLessThan(requestOrder);
    expect(result.current.snapshot).toEqual(READY_SNAPSHOT);

    unmount();
    expect(off).toHaveBeenCalledTimes(1);
    expect(api.unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('接收主进程推送并忽略旧版本快照', async () => {
    // 捕获注册的推送监听
    let push: ((snapshot: LocalLlmSnapshot) => void) | null = null;
    const api = createApi({
      onSnapshotChanged: jest.fn((listener: (snapshot: LocalLlmSnapshot) => void) => {
        push = listener;
        return () => undefined;
      }),
    });
    const { result } = renderHook(() => useLocalLlmController(api));
    await waitFor(() => expect(result.current.booting).toBe(false));
    expect(push).not.toBeNull();

    act(() => push?.(UNAVAILABLE_SNAPSHOT));
    expect(result.current.snapshot).toEqual(UNAVAILABLE_SNAPSHOT);
    // 旧版本推送不能覆盖新快照
    act(() => push?.(READY_SNAPSHOT));
    expect(result.current.snapshot?.revision).toBe(UNAVAILABLE_SNAPSHOT.revision);
  });

  it('相同动作进行中忽略重复调用，完成后可再次触发', async () => {
    // 手动控制首次加载请求的完成时机
    let resolveLoad: ((snapshot: LocalLlmSnapshot) => void) | null = null;
    const loadPromise = new Promise<LocalLlmSnapshot>((resolve) => {
      resolveLoad = resolve;
    });
    const loadInstance = jest.fn(() => loadPromise);
    const api = createApi({ loadInstance });
    const { result } = renderHook(() => useLocalLlmController(api));
    await waitFor(() => expect(result.current.booting).toBe(false));

    // 同一帧内连续触发两次加载
    let first = Promise.resolve();
    let second = Promise.resolve();
    act(() => {
      first = result.current.loadInstance('qwen', {});
      second = result.current.loadInstance('qwen', {});
    });
    expect(loadInstance).toHaveBeenCalledTimes(1);
    expect(loadInstance).toHaveBeenCalledWith({ modelId: 'qwen', preset: {} });
    expect(result.current.pending.has('loadInstance')).toBe(true);

    await act(async () => {
      resolveLoad?.(READY_SNAPSHOT);
      await Promise.all([first, second]);
    });
    expect(result.current.pending.has('loadInstance')).toBe(false);

    // 完成后可再次发起
    await act(async () => {
      await result.current.loadInstance('qwen', {});
    });
    expect(loadInstance).toHaveBeenCalledTimes(2);
  });

  it('管理调用失败映射为统一提示，不暴露原始错误文本', async () => {
    const api = createApi({
      loadInstance: jest.fn(async () => {
        throw new Error('ENOENT C:/secret/module.bin');
      }),
    });
    const { result } = renderHook(() => useLocalLlmController(api));
    await waitFor(() => expect(result.current.booting).toBe(false));

    await act(async () => {
      await result.current.loadInstance('qwen', {});
    });
    expect(result.current.failureMessage).toBe(LOCAL_LLM_UNAVAILABLE_MESSAGE);
    expect(result.current.failureMessage).not.toContain('ENOENT');
    expect(result.current.failureMessage).not.toContain('secret');
    expect(result.current.pending.has('loadInstance')).toBe(false);

    act(() => result.current.dismissFailure());
    expect(result.current.failureMessage).toBeNull();
  });

  it('选择模块取消时不提交，选择成功后提交 selection', async () => {
    const pickModule = jest
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ kind: 'file', path: 'C:/modules/local-llm.json' });
    const selectModule = jest.fn(async () => READY_SNAPSHOT);
    const api = createApi({ pickModule, selectModule });
    const { result } = renderHook(() => useLocalLlmController(api));
    await waitFor(() => expect(result.current.booting).toBe(false));

    await act(async () => {
      await result.current.selectFolder();
    });
    expect(pickModule).toHaveBeenNthCalledWith(1, 'folder');
    expect(selectModule).not.toHaveBeenCalled();
    expect(result.current.pending.size).toBe(0);

    await act(async () => {
      await result.current.selectFile();
    });
    expect(pickModule).toHaveBeenNthCalledWith(2, 'file');
    expect(selectModule).toHaveBeenCalledWith({
      kind: 'file',
      path: 'C:/modules/local-llm.json',
    });
    expect(result.current.pending.size).toBe(0);
  });

  it('扫描、清除与卸载按契约参数调用管理接口', async () => {
    const api = createApi();
    const { result } = renderHook(() => useLocalLlmController(api));
    await waitFor(() => expect(result.current.booting).toBe(false));

    await act(async () => {
      await result.current.scanModels();
      await result.current.unloadInstance('inst-1');
      await result.current.unloadInstance('inst-2', true);
      await result.current.clearModule();
    });
    expect(api.scanModels).toHaveBeenCalledWith({ force: true });
    expect(api.unloadInstance).toHaveBeenNthCalledWith(1, {
      instanceId: 'inst-1',
      force: false,
    });
    expect(api.unloadInstance).toHaveBeenNthCalledWith(2, {
      instanceId: 'inst-2',
      force: true,
    });
    expect(api.clearModule).toHaveBeenCalledTimes(1);
  });

  it('订阅失败时回退读取管理快照', async () => {
    const api = createApi({
      subscribe: jest.fn(async () => {
        throw new Error('ipc unavailable');
      }),
    });
    const { result } = renderHook(() => useLocalLlmController(api));
    await waitFor(() => expect(result.current.booting).toBe(false));

    expect(api.readSnapshot).toHaveBeenCalledTimes(1);
    expect(result.current.snapshot).toEqual(READY_SNAPSHOT);
    expect(result.current.failureMessage).toBeNull();
  });

  it('订阅与回退读取均失败时展示统一提示', async () => {
    const api = createApi({
      subscribe: jest.fn(async () => {
        throw new Error('ipc unavailable');
      }),
      readSnapshot: jest.fn(async () => {
        throw new Error('network down');
      }),
    });
    const { result } = renderHook(() => useLocalLlmController(api));
    await waitFor(() => expect(result.current.booting).toBe(false));

    expect(result.current.snapshot).toBeNull();
    expect(result.current.failureMessage).toBe(LOCAL_LLM_UNAVAILABLE_MESSAGE);
  });

  it('启动时读取可安装版本列表，安装期间展示 pending 并防重', async () => {
    let resolveInstall: ((snapshot: LocalLlmSnapshot) => void) | null = null;
    const installPromise = new Promise<LocalLlmSnapshot>((resolve) => {
      resolveInstall = resolve;
    });
    const installModule = jest.fn(() => installPromise);
    const api = createApi({
      listInstallableModules: jest.fn(async () => [
        { moduleId: 'dev.yuna.local-llm-smoke', moduleVersion: '0.1.0' },
      ]),
      installModule,
    });
    const { result } = renderHook(() => useLocalLlmController(api));
    await waitFor(() => expect(result.current.booting).toBe(false));
    await waitFor(() => expect(result.current.installableModules).toHaveLength(1));

    let first = Promise.resolve();
    let second = Promise.resolve();
    act(() => {
      first = result.current.installModule('dev.yuna.local-llm-smoke', '0.1.0');
      second = result.current.installModule('dev.yuna.local-llm-smoke', '0.1.0');
    });
    expect(installModule).toHaveBeenCalledTimes(1);
    expect(installModule).toHaveBeenCalledWith({
      moduleId: 'dev.yuna.local-llm-smoke',
      moduleVersion: '0.1.0',
    });
    expect(result.current.pending.has('installModule')).toBe(true);

    await act(async () => {
      resolveInstall?.(READY_SNAPSHOT);
      await Promise.all([first, second]);
    });
    expect(result.current.pending.has('installModule')).toBe(false);
    expect(result.current.snapshot).toEqual(READY_SNAPSHOT);
  });
});
