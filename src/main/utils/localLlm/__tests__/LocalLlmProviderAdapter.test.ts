/**
 * 本地 LLM 供应商适配器测试：无引擎、冷启动共享等待、超时、取消、切换与崩溃。
 *
 * @jest-environment node
 */

import {
  LOCAL_LLM_UNAVAILABLE_MESSAGE,
  type LocalLlmInstanceSnapshot,
  type LocalLlmModelSummary,
  type LocalLlmSnapshot,
} from '../../../../shared/localLlm/contracts';
import type { LocalLlmHttpClient } from '../LocalLlmHttpClient';
import {
  LocalLlmProviderAdapter,
  LocalLlmProviderError,
  type LocalLlmProviderSupervisorPort,
} from '../LocalLlmProviderAdapter';

// 构造默认模型能力
function createCapabilities(toolCalling: boolean) {
  return {
    text: true,
    vision: true,
    toolCalling,
    streaming: true,
    reasoning: true,
    speculativeDecoding: false,
    lora: false,
  };
}

// 构造模型摘要
function createModel(id = 'model-a', displayName = 'Model A'): LocalLlmModelSummary {
  return {
    id,
    displayName,
    family: null,
    quantization: null,
    parameterCount: null,
    contextLength: 8192,
    sizeBytes: 1024,
    capabilities: createCapabilities(true),
    resources: { hasPrimary: true, hasMmproj: false, hasDraft: false, loraCount: 0 },
    estimatedMemoryBytes: null,
    loadable: true,
    instanceId: null,
    instanceState: null,
  };
}

// 构造实例摘要
function createInstance(
  state: LocalLlmInstanceSnapshot['state'],
  modelId = 'model-a',
): LocalLlmInstanceSnapshot {
  return {
    id: `instance-${modelId}`,
    modelId,
    state,
    backend: 'cpu',
    progress: null,
    activeRequests: 0,
    queuedRequests: 0,
    loadedAt: null,
    lastUsedAt: null,
    canUnload: false,
  };
}

// 构造快照
function createSnapshot(overrides: Partial<LocalLlmSnapshot> = {}): LocalLlmSnapshot {
  return {
    revision: 1,
    updatedAt: '2026-12-19T00:00:00.000Z',
    managerState: 'ready',
    configured: true,
    module: {
      moduleId: 'test.local-llm',
      moduleVersion: '1.0.0',
      platform: 'win32',
      arch: 'x64',
      hostProtocol: { min: 1, max: 1 },
    },
    capabilities: null,
    models: [createModel()],
    instances: [],
    activities: [],
    userMessage: null,
    canSelectModule: true,
    canScanModels: true,
    ...overrides,
  };
}

// 构造只暴露网关连接信息的 HTTP 客户端桩
function createClient(port: number): LocalLlmHttpClient {
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    getGatewayConnection: () => ({
      baseUrl: `http://127.0.0.1:${port}`,
      token: `token-${port}`,
    }),
  } as unknown as LocalLlmHttpClient;
}

// 监督器测试替身
interface FakeSupervisor extends LocalLlmProviderSupervisorPort {
  // 发布新快照
  publish(snapshot: LocalLlmSnapshot): void;
  // 设置当前客户端
  setClient(client: LocalLlmHttpClient | null): void;
  // 设置当前快照
  setSnapshot(snapshot: LocalLlmSnapshot): void;
  // 触发加载的调用记录
  loadInstance: jest.Mock;
  // 实例刷新调用记录
  refreshInstances: jest.Mock;
}

// 创建监督器测试替身
function createSupervisor(initial: LocalLlmSnapshot): FakeSupervisor {
  // 当前快照
  let snapshot = initial;
  // 当前客户端
  let client: LocalLlmHttpClient | null = createClient(41000);
  // 订阅者集合
  const listeners = new Set<(value: LocalLlmSnapshot) => void>();
  const fake: FakeSupervisor = {
    getSnapshot: () => snapshot,
    getHttpClient: () => client,
    loadInstance: jest.fn(async () => ({ snapshot, fault: null })),
    refreshInstances: jest.fn(async () => ({ snapshot, fault: null })),
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    publish(next) {
      snapshot = next;
      for (const listener of [...listeners]) {
        listener(next);
      }
    },
    setClient(next) {
      client = next;
    },
    setSnapshot(next) {
      snapshot = next;
    },
  };
  return fake;
}

// 推进微任务队列
async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

describe('LocalLlmProviderAdapter', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('未配置模块时返回统一不可用错误', async () => {
    const supervisor = createSupervisor(
      createSnapshot({ managerState: 'unconfigured', configured: false, models: [] }),
    );
    const adapter = new LocalLlmProviderAdapter({ supervisor });
    await expect(adapter.ensureModelReady({ modelId: 'model-a' })).rejects.toMatchObject({
      message: LOCAL_LLM_UNAVAILABLE_MESSAGE,
      fault: { code: 'module_not_configured' },
    });
  });

  it('已就绪实例直接返回动态连接信息且标识为本地 LLM', async () => {
    const readySnapshot = createSnapshot({ instances: [createInstance('ready')] });
    const supervisor = createSupervisor(readySnapshot);
    const adapter = new LocalLlmProviderAdapter({ supervisor });
    const connection = await adapter.ensureModelReady({ modelId: 'model-a' });
    expect(connection).toEqual({
      baseUrl: 'http://127.0.0.1:41000/v1',
      token: 'token-41000',
      modelId: 'model-a',
      capabilities: createCapabilities(true),
      contextLength: 8192,
    });
    expect(adapter.getProviderId()).toBe('local-llm');
    expect(adapter.getProviderLabel()).toBe('本地 LLM');
    expect(supervisor.loadInstance).not.toHaveBeenCalled();
  });

  it('同一模型并发首次请求只触发一次加载并共享就绪等待', async () => {
    const supervisor = createSupervisor(createSnapshot());
    const adapter = new LocalLlmProviderAdapter({ supervisor });
    const first = adapter.ensureModelReady({ modelId: 'model-a' });
    const second = adapter.ensureModelReady({ modelId: 'model-a' });
    await flushMicrotasks();
    expect(supervisor.loadInstance).toHaveBeenCalledTimes(1);
    expect(supervisor.loadInstance).toHaveBeenCalledWith({
      modelId: 'model-a',
      preset: { readinessTimeoutMs: 300000 },
    });
    expect(adapter.isLoading('model-a')).toBe(true);
    supervisor.publish(createSnapshot({ revision: 2, instances: [createInstance('ready')] }));
    const [a, b] = await Promise.all([first, second]);
    expect(a.token).toBe('token-41000');
    expect(b.token).toBe('token-41000');
    expect(adapter.isLoading('model-a')).toBe(false);
  });

  it('等待超过普通上游首包 60 秒后仍可成功就绪', async () => {
    jest.useFakeTimers();
    const supervisor = createSupervisor(createSnapshot());
    const adapter = new LocalLlmProviderAdapter({ supervisor });
    const pending = adapter.ensureModelReady({ modelId: 'model-a' });
    await flushMicrotasks();
    jest.advanceTimersByTime(61_000);
    await flushMicrotasks();
    supervisor.publish(createSnapshot({ revision: 2, instances: [createInstance('ready')] }));
    const connection = await pending;
    expect(connection.token).toBe('token-41000');
  });

  it('超过就绪等待阈值时返回稳定超时故障', async () => {
    jest.useFakeTimers();
    const supervisor = createSupervisor(createSnapshot());
    const adapter = new LocalLlmProviderAdapter({ supervisor });
    const assertion = expect(adapter.ensureModelReady({ modelId: 'model-a' })).rejects.toMatchObject({
      message: LOCAL_LLM_UNAVAILABLE_MESSAGE,
      fault: { code: 'model_load_timeout' },
    });
    await flushMicrotasks();
    jest.advanceTimersByTime(300_001);
    await flushMicrotasks();
    await assertion;
    expect(adapter.isLoading('model-a')).toBe(false);
  });

  it('单个等待者取消只影响自身，其他等待者仍可拿到连接', async () => {
    const supervisor = createSupervisor(createSnapshot());
    const adapter = new LocalLlmProviderAdapter({ supervisor });
    const controller = new AbortController();
    const cancelled = adapter.ensureModelReady({ modelId: 'model-a', signal: controller.signal });
    const kept = adapter.ensureModelReady({ modelId: 'model-a' });
    await flushMicrotasks();
    controller.abort();
    await expect(cancelled).rejects.toMatchObject({ fault: { code: 'chat_cancelled' } });
    supervisor.publish(createSnapshot({ revision: 2, instances: [createInstance('ready')] }));
    await expect(kept).resolves.toMatchObject({ token: 'token-41000' });
    expect(supervisor.loadInstance).toHaveBeenCalledTimes(1);
  });

  it('加载期间引擎崩溃时等待以引擎不可用结束', async () => {
    const supervisor = createSupervisor(createSnapshot());
    const adapter = new LocalLlmProviderAdapter({ supervisor });
    const pending = adapter.ensureModelReady({ modelId: 'model-a' });
    await flushMicrotasks();
    supervisor.publish(
      createSnapshot({ revision: 2, managerState: 'unavailable', models: [], instances: [] }),
    );
    await expect(pending).rejects.toMatchObject({ fault: { code: 'engine_unavailable' } });
  });

  it('引擎切换后同一模型返回新的动态连接', async () => {
    const supervisor = createSupervisor(
      createSnapshot({ instances: [createInstance('ready')] }),
    );
    const adapter = new LocalLlmProviderAdapter({ supervisor });
    const first = await adapter.ensureModelReady({ modelId: 'model-a' });
    supervisor.setClient(createClient(42000));
    const second = await adapter.ensureModelReady({ modelId: 'model-a' });
    expect(first.baseUrl).toBe('http://127.0.0.1:41000/v1');
    expect(second.baseUrl).toBe('http://127.0.0.1:42000/v1');
    expect(second.token).toBe('token-42000');
  });

  it('加载返回排队状态后通过刷新实例感知就绪', async () => {
    jest.useFakeTimers();
    const supervisor = createSupervisor(createSnapshot());
    // 模拟引擎 load 立即返回 queued，并随后在刷新时变为 ready
    let refreshCount = 0;
    supervisor.loadInstance.mockImplementation(async () => {
      const queued = createSnapshot({
        revision: 2,
        instances: [createInstance('queued')],
      });
      supervisor.publish(queued);
      return { snapshot: queued, fault: null };
    });
    supervisor.refreshInstances.mockImplementation(async () => {
      refreshCount += 1;
      const next =
        refreshCount >= 2
          ? createSnapshot({ revision: 3, instances: [createInstance('ready')] })
          : createSnapshot({ revision: 2, instances: [createInstance('loading')] });
      supervisor.publish(next);
      return { snapshot: next, fault: null };
    });
    const adapter = new LocalLlmProviderAdapter({ supervisor });
    const pending = adapter.ensureModelReady({ modelId: 'model-a' });
    await flushMicrotasks();
    jest.advanceTimersByTime(500);
    await flushMicrotasks();
    jest.advanceTimersByTime(500);
    await flushMicrotasks();
    await expect(pending).resolves.toMatchObject({ token: 'token-41000' });
    expect(supervisor.refreshInstances.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('释放适配器会以统一错误取消等待', async () => {
    const supervisor = createSupervisor(createSnapshot());
    const adapter = new LocalLlmProviderAdapter({ supervisor });
    const pending = adapter.ensureModelReady({ modelId: 'model-a' });
    await flushMicrotasks();
    adapter.dispose();
    await expect(pending).rejects.toBeInstanceOf(LocalLlmProviderError);
    await expect(
      adapter.ensureModelReady({ modelId: 'model-a' }),
    ).rejects.toMatchObject({ fault: { code: 'engine_unavailable' } });
  });
});
