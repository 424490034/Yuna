/**
 * 本地 LLM 管理路由处理器测试：快照、选择、清除、扫描、加载与卸载及统一错误映射。
 *
 * @jest-environment node
 */

import {
  LOCAL_LLM_MANAGEMENT_ROUTES,
  LOCAL_LLM_UNAVAILABLE_MESSAGE,
  type LocalLlmSnapshot,
} from '../../../../../../shared/localLlm/contracts';
import { NodeIPCServerUrl } from '../../../consts/router';
import type { LocalLlmService } from '../../../../localLlm/LocalLlmService';
import type { LocalLlmSupervisorOperationResult } from '../../../../localLlm/LocalLlmSupervisor';
import { createLocalLlmHandlers } from '../handlers';
import {
  clearLocalGatewayRequestLog,
  recordLocalGatewayRequest,
} from '../../../../aiRuntime/gateway/localGateway/localGatewayRequestLog';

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

// 创建服务替身与处理器
function createHarness() {
  const snapshot = createSnapshot(2);
  const ok = jest.fn(
    async (): Promise<LocalLlmSupervisorOperationResult> => ({ snapshot, fault: null }),
  );
  const service = {
    getSnapshot: jest.fn(() => snapshot),
    getDistributionListing: jest.fn(() => ({
      modules: [{ moduleId: 'dev.yuna.local-llm-smoke', moduleVersion: '0.1.0' }],
    })),
    refreshInstances: jest.fn(async () => ({ snapshot, fault: null })),
    selectModule: ok,
    clearModule: ok,
    scanModels: ok,
    loadInstance: ok,
    unloadInstance: ok,
    estimateMemory: jest.fn(async (): Promise<unknown> => ({
      ok: true,
      value: {
        backend: 'cuda',
        totalBytes: 1024,
        vramBytes: 1024,
        ramBytes: 0,
        memoryBudgetBytes: 2048,
        fits: true,
      },
    })),
    getLogTail: jest.fn(async () => ({
      file: 'llama-server-inst-1.log',
      lines: ['line one', 'line two'],
    })),
    installDistributionModule: jest.fn(async (): Promise<unknown> => ({
      ok: true,
      value: {
        moduleId: 'dev.yuna.local-llm-smoke',
        moduleVersion: '0.1.0',
        moduleRoot: 'C:\\modules\\dev.yuna.local-llm-smoke\\0.1.0',
        selection: { kind: 'folder', path: 'C:\\modules\\dev.yuna.local-llm-smoke\\0.1.0' },
        reusedExisting: false,
      },
    })),
  };
  const handlers = createLocalLlmHandlers(
    () => service as unknown as LocalLlmService,
  );
  return { handlers, service, snapshot };
}

describe('localLlm 管理路由处理器', () => {
  it('共享契约路由路径与宿主路由枚举一致', () => {
    expect(NodeIPCServerUrl.LocalLlmSnapshot).toBe(LOCAL_LLM_MANAGEMENT_ROUTES.snapshot.path);
    expect(NodeIPCServerUrl.LocalLlmSelectModule).toBe(LOCAL_LLM_MANAGEMENT_ROUTES.selectModule.path);
    expect(NodeIPCServerUrl.LocalLlmClearModule).toBe(LOCAL_LLM_MANAGEMENT_ROUTES.clearModule.path);
    expect(NodeIPCServerUrl.LocalLlmScanModels).toBe(LOCAL_LLM_MANAGEMENT_ROUTES.scanModels.path);
    expect(NodeIPCServerUrl.LocalLlmModelsEstimate).toBe(
      LOCAL_LLM_MANAGEMENT_ROUTES.estimateMemory.path,
    );
    expect(NodeIPCServerUrl.LocalLlmLoadInstance).toBe(LOCAL_LLM_MANAGEMENT_ROUTES.loadInstance.path);
    expect(NodeIPCServerUrl.LocalLlmUnloadInstance).toBe(
      LOCAL_LLM_MANAGEMENT_ROUTES.unloadInstance.path,
    );
    expect(NodeIPCServerUrl.LocalLlmDistributionList).toBe(
      LOCAL_LLM_MANAGEMENT_ROUTES.listDistribution.path,
    );
    expect(NodeIPCServerUrl.LocalLlmLogTail).toBe(LOCAL_LLM_MANAGEMENT_ROUTES.logTail.path);
    expect(NodeIPCServerUrl.LocalLlmGatewayRequestLog).toBe(
      LOCAL_LLM_MANAGEMENT_ROUTES.gatewayRequestLog.path,
    );
    expect(NodeIPCServerUrl.LocalLlmDiscoverModels).toBe(LOCAL_LLM_MANAGEMENT_ROUTES.discoverModels.path);
    expect(NodeIPCServerUrl.LocalLlmDiscoverFiles).toBe(LOCAL_LLM_MANAGEMENT_ROUTES.discoverFiles.path);
    expect(NodeIPCServerUrl.LocalLlmDiscoverDownload).toBe(
      LOCAL_LLM_MANAGEMENT_ROUTES.downloadDiscoverFile.path,
    );
    expect(NodeIPCServerUrl.LocalLlmDiscoverDownloadStatus).toBe(
      LOCAL_LLM_MANAGEMENT_ROUTES.downloadDiscoverStatus.path,
    );
    expect(NodeIPCServerUrl.LocalLlmDiscoverDownloadCancel).toBe(
      LOCAL_LLM_MANAGEMENT_ROUTES.cancelDiscoverDownload.path,
    );
    expect(NodeIPCServerUrl.LocalLlmDiscoverModelUpdates).toBe(
      LOCAL_LLM_MANAGEMENT_ROUTES.checkModelUpdates.path,
    );
    expect(NodeIPCServerUrl.LocalLlmBenchmark).toBe(LOCAL_LLM_MANAGEMENT_ROUTES.benchmark.path);
    expect(NodeIPCServerUrl.LocalLlmAutoGpuLayers).toBe(
      LOCAL_LLM_MANAGEMENT_ROUTES.autoGpuLayers.path,
    );
    expect(NodeIPCServerUrl.LocalLlmQuantize).toBe(LOCAL_LLM_MANAGEMENT_ROUTES.quantizeModel.path);
    expect(NodeIPCServerUrl.LocalLlmQuantizeStatus).toBe(
      LOCAL_LLM_MANAGEMENT_ROUTES.quantizeStatus.path,
    );
    expect(NodeIPCServerUrl.LocalLlmQuantizeCancel).toBe(
      LOCAL_LLM_MANAGEMENT_ROUTES.cancelQuantize.path,
    );
    expect(NodeIPCServerUrl.LocalLlmGenerateImatrix).toBe(
      LOCAL_LLM_MANAGEMENT_ROUTES.generateImatrix.path,
    );
    expect(NodeIPCServerUrl.LocalLlmImatrixStatus).toBe(
      LOCAL_LLM_MANAGEMENT_ROUTES.imatrixStatus.path,
    );
    expect(NodeIPCServerUrl.LocalLlmImatrixCancel).toBe(
      LOCAL_LLM_MANAGEMENT_ROUTES.cancelImatrix.path,
    );
    expect(NodeIPCServerUrl.LocalLlmConvertHfToGguf).toBe(
      LOCAL_LLM_MANAGEMENT_ROUTES.convertHfToGguf.path,
    );
    expect(NodeIPCServerUrl.LocalLlmConvertHfStatus).toBe(
      LOCAL_LLM_MANAGEMENT_ROUTES.convertHfStatus.path,
    );
    expect(NodeIPCServerUrl.LocalLlmConvertHfCancel).toBe(
      LOCAL_LLM_MANAGEMENT_ROUTES.cancelHfConvert.path,
    );
    expect(NodeIPCServerUrl.LocalLlmLlamaBuild).toBe(LOCAL_LLM_MANAGEMENT_ROUTES.getLlamaBuild.path);
    expect(NodeIPCServerUrl.LocalLlmLlamaBuildSet).toBe(
      LOCAL_LLM_MANAGEMENT_ROUTES.setLlamaBuild.path,
    );
    expect(NodeIPCServerUrl.LocalLlmModelBuild).toBe(LOCAL_LLM_MANAGEMENT_ROUTES.getModelBuild.path);
    expect(NodeIPCServerUrl.LocalLlmModelBuildSet).toBe(
      LOCAL_LLM_MANAGEMENT_ROUTES.setModelBuild.path,
    );
    expect(NodeIPCServerUrl.LocalLlmGpuSweep).toBe(LOCAL_LLM_MANAGEMENT_ROUTES.gpuSweep.path);
    expect(NodeIPCServerUrl.LocalLlmGpuSweepStatus).toBe(
      LOCAL_LLM_MANAGEMENT_ROUTES.gpuSweepStatus.path,
    );
    expect(NodeIPCServerUrl.LocalLlmConvertLora).toBe(
      LOCAL_LLM_MANAGEMENT_ROUTES.convertLoraToGguf.path,
    );
    expect(NodeIPCServerUrl.LocalLlmConvertLoraStatus).toBe(
      LOCAL_LLM_MANAGEMENT_ROUTES.convertLoraStatus.path,
    );
    expect(NodeIPCServerUrl.LocalLlmConvertLoraCancel).toBe(
      LOCAL_LLM_MANAGEMENT_ROUTES.cancelLoraConvert.path,
    );
    expect(NodeIPCServerUrl.LocalLlmModeDefaults).toBe(
      LOCAL_LLM_MANAGEMENT_ROUTES.getModeDefaults.path,
    );
    expect(NodeIPCServerUrl.LocalLlmModeDefaultsSet).toBe(
      LOCAL_LLM_MANAGEMENT_ROUTES.setModeDefaults.path,
    );
    expect(NodeIPCServerUrl.LocalLlmInstallModule).toBe(
      LOCAL_LLM_MANAGEMENT_ROUTES.installModule.path,
    );
  });

  it('快照路由直接返回最新契约快照', async () => {
    const { handlers, snapshot } = createHarness();
    await expect(handlers.snapshot()).resolves.toBe(snapshot);
  });

  it('选择模块成功时透传 selection 并返回最新快照', async () => {
    const { handlers, service, snapshot } = createHarness();
    const selection = { kind: 'folder' as const, path: 'C:\\modules\\a' };
    await expect(
      handlers.selectModule({ requestBody: { body: { selection } } }),
    ).resolves.toBe(snapshot);
    expect(service.selectModule).toHaveBeenCalledWith(selection);
  });

  it('选择失败只抛出统一提示，不泄露底层错误文本与路径', async () => {
    const { handlers, service } = createHarness();
    service.selectModule.mockResolvedValue({
      snapshot: createSnapshot(),
      fault: {
        code: 'module_manifest_signature_invalid',
        detail: { path: 'C:\\secret\\module', reason: 'bad_signature' },
      },
    });
    await expect(
      handlers.selectModule({
        requestBody: { body: { selection: { kind: 'folder', path: 'C:\\bad' } } },
      }),
    ).rejects.toThrow(LOCAL_LLM_UNAVAILABLE_MESSAGE);
  });

  it('非法选择请求体直接拒绝且不调用服务', async () => {
    const { handlers, service } = createHarness();
    await expect(
      handlers.selectModule({ requestBody: { body: { selection: { kind: 'x' } } } }),
    ).rejects.toThrow(LOCAL_LLM_UNAVAILABLE_MESSAGE);
    expect(service.selectModule).not.toHaveBeenCalled();
  });

  it('清除模块返回最新快照，失败映射统一提示', async () => {
    const { handlers, service, snapshot } = createHarness();
    await expect(handlers.clearModule()).resolves.toBe(snapshot);
    service.clearModule.mockResolvedValue({
      snapshot: createSnapshot(),
      fault: { code: 'config_write_failed', detail: null },
    });
    await expect(handlers.clearModule()).rejects.toThrow(LOCAL_LLM_UNAVAILABLE_MESSAGE);
  });

  it('扫描请求透传 force 参数，非法请求拒绝', async () => {
    const { handlers, service } = createHarness();
    await handlers.scanModels({ requestBody: { body: { force: true } } });
    expect(service.scanModels).toHaveBeenCalledWith({ force: true });
    await expect(
      handlers.scanModels({ requestBody: { body: { force: 'yes' } as never } }),
    ).rejects.toThrow(LOCAL_LLM_UNAVAILABLE_MESSAGE);
  });

  it('加载实例校验并透传请求体', async () => {
    const { handlers, service } = createHarness();
    const request = { modelId: 'model-a', preset: { threads: 4 } };
    await handlers.loadInstance({ requestBody: { body: request } });
    expect(service.loadInstance).toHaveBeenCalledWith(request);
    await expect(
      handlers.loadInstance({ requestBody: { body: { modelId: '', preset: {} } } }),
    ).rejects.toThrow(LOCAL_LLM_UNAVAILABLE_MESSAGE);
  });

  it('卸载实例校验 instanceId 并透传 force', async () => {
    const { handlers, service } = createHarness();
    await handlers.unloadInstance({
      requestBody: { body: { instanceId: 'instance-1', force: true } },
    });
    expect(service.unloadInstance).toHaveBeenCalledWith({
      instanceId: 'instance-1',
      force: true,
    });
    await expect(
      handlers.unloadInstance({ requestBody: { body: { instanceId: '' } } }),
    ).rejects.toThrow(LOCAL_LLM_UNAVAILABLE_MESSAGE);
  });

  it('返回受信分发清单中的可安装版本列表', async () => {
    const { handlers } = createHarness();
    await expect(handlers.distributionList()).resolves.toEqual({
      modules: [{ moduleId: 'dev.yuna.local-llm-smoke', moduleVersion: '0.1.0' }],
    });
  });

  it('按加载预设请求估算并返回估算结果，失败映射统一提示', async () => {
    const { handlers, service } = createHarness();
    const request = { modelId: 'model-a', preset: { contextSize: 4096 } };
    await expect(
      handlers.estimateMemory({ requestBody: { body: request } }),
    ).resolves.toMatchObject({ totalBytes: 1024, fits: true });
    expect(service.estimateMemory).toHaveBeenCalledWith(request);
    service.estimateMemory.mockResolvedValueOnce({
      ok: false,
      fault: { code: 'model_not_found', detail: null },
    });
    await expect(
      handlers.estimateMemory({ requestBody: { body: request } }),
    ).rejects.toThrow(LOCAL_LLM_UNAVAILABLE_MESSAGE);
    await expect(
      handlers.estimateMemory({ requestBody: { body: { modelId: '', preset: {} } } }),
    ).rejects.toThrow(LOCAL_LLM_UNAVAILABLE_MESSAGE);
  });

  it('读取日志尾部并校验 maxLines 范围', async () => {
    const { handlers, service } = createHarness();
    await expect(
      handlers.logTail({ requestBody: { body: { maxLines: 100 } } }),
    ).resolves.toEqual({ file: 'llama-server-inst-1.log', lines: ['line one', 'line two'] });
    expect(service.getLogTail).toHaveBeenCalledWith(100);
    await expect(handlers.logTail()).resolves.toMatchObject({ lines: ['line one', 'line two'] });
    expect(service.getLogTail).toHaveBeenLastCalledWith(200);
    await expect(
      handlers.logTail({ requestBody: { body: { maxLines: 501 } } }),
    ).rejects.toThrow(LOCAL_LLM_UNAVAILABLE_MESSAGE);
  });

  it('读取最近本地网关请求用量', async () => {
    clearLocalGatewayRequestLog();
    recordLocalGatewayRequest({
      gatewayId: 'gw-test',
      gatewayName: '测试网关',
      providerId: 'local-llm',
      modelId: 'model-a',
      usage: {
        inputTokens: 2,
        outputTokens: 3,
        cachedTokens: 1,
        cachedWriteTokens: 0,
      } as never,
      at: 1000,
    });
    const { handlers } = createHarness();
    const result = await handlers.gatewayRequestLog();
    expect(result.entries[0]).toMatchObject({
      gatewayId: 'gw-test',
      modelId: 'model-a',
      inputTokens: 2,
      outputTokens: 3,
      totalTokens: 6,
    });
    clearLocalGatewayRequestLog();
  });

  it('Discover 搜索拒绝空关键词与越界 limit', async () => {
    const { handlers } = createHarness();
    await expect(handlers.discoverModels()).rejects.toThrow(LOCAL_LLM_UNAVAILABLE_MESSAGE);
    await expect(
      handlers.discoverModels({ requestBody: { body: { query: '   ' } } }),
    ).rejects.toThrow(LOCAL_LLM_UNAVAILABLE_MESSAGE);
    await expect(
      handlers.discoverModels({ requestBody: { body: { query: 'qwen', limit: 51 } } }),
    ).rejects.toThrow(LOCAL_LLM_UNAVAILABLE_MESSAGE);
  });

  it('Discover 文件详情拒绝非法仓库 ID', async () => {
    const { handlers } = createHarness();
    await expect(handlers.discoverFiles()).rejects.toThrow(LOCAL_LLM_UNAVAILABLE_MESSAGE);
    await expect(
      handlers.discoverFiles({ requestBody: { body: { id: 'not-a-repo-id' } } }),
    ).rejects.toThrow(LOCAL_LLM_UNAVAILABLE_MESSAGE);
  });

  it('安装模块只透传 moduleId 与 moduleVersion，成功返回最新快照', async () => {
    const { handlers, service, snapshot } = createHarness();
    await expect(
      handlers.installModule({
        requestBody: {
          body: { moduleId: 'dev.yuna.local-llm-smoke', moduleVersion: '0.1.0' },
        },
      }),
    ).resolves.toBe(snapshot);
    expect(service.installDistributionModule).toHaveBeenCalledWith({
      moduleId: 'dev.yuna.local-llm-smoke',
      moduleVersion: '0.1.0',
    });
    await expect(
      handlers.installModule({ requestBody: { body: { moduleId: '', moduleVersion: '0.1.0' } } }),
    ).rejects.toThrow(LOCAL_LLM_UNAVAILABLE_MESSAGE);
    expect(service.installDistributionModule).toHaveBeenCalledTimes(1);
  });

  it('安装失败映射统一提示，不泄露底层下载或签名细节', async () => {
    const { handlers, service } = createHarness();
    service.installDistributionModule.mockResolvedValue({
      ok: false,
      fault: {
        code: 'module_manifest_signature_invalid',
        detail: { path: 'C:\\secret\\module', reason: 'bad_signature' },
      },
    });
    await expect(
      handlers.installModule({
        requestBody: { body: { moduleId: 'dev.yuna.local-llm-smoke', moduleVersion: '0.1.0' } },
      }),
    ).rejects.toThrow(LOCAL_LLM_UNAVAILABLE_MESSAGE);
  });

  it('服务不可用时所有路由统一失败', async () => {
    const handlers = createLocalLlmHandlers(() => null);
    await expect(handlers.snapshot()).rejects.toThrow(LOCAL_LLM_UNAVAILABLE_MESSAGE);
    await expect(handlers.clearModule()).rejects.toThrow(LOCAL_LLM_UNAVAILABLE_MESSAGE);
  });
});
