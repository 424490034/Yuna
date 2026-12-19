/**
 * 本地 LLM 供应商适配器。
 *
 * 向现有模型网关动态提供当前引擎端点、令牌与模型目录，并负责冷启动时按模型共享就绪等待。
 * 临时端点与令牌只存在于主进程内存，不写入配置、日志或渲染层。
 */

import {
  LOCAL_LLM_PROVIDER_ID,
  LOCAL_LLM_UNAVAILABLE_MESSAGE,
  createLocalLlmFault,
  localLlmUserMessageForFault,
  resolveLocalLlmReadinessTimeoutMs,
  type LocalLlmFault,
  type LocalLlmFaultCode,
  type LocalLlmLoadPreset,
  type LocalLlmLoadRequest,
  type LocalLlmModelCapabilities,
  type LocalLlmModelSummary,
  type LocalLlmSnapshot,
} from '../../../shared/localLlm/contracts';
import type {
  LocalLlmHttpClient,
  LocalLlmGatewayConnectionInfo,
} from './LocalLlmHttpClient';
import type {
  LocalLlmSupervisorOperationResult,
} from './LocalLlmSupervisor';

// 已就绪实例在快照中允许进入转发流程的状态集合
const READY_INSTANCE_STATES: ReadonlySet<string> = new Set(['ready', 'busy', 'idle']);

// 本地 LLM 供应商对网关暴露的连接信息
export interface LocalLlmProviderConnection {
  // OpenAI 兼容接口的基址，已包含 /v1
  baseUrl: string;
  // 本次启动的鉴权令牌，仅用于主进程内存中的请求头
  token: string;
  // 模型 ID
  modelId: string;
  // 模型能力摘要
  capabilities: LocalLlmModelCapabilities | null;
  // 模型上下文长度；未知时为 null
  contextLength: number | null;
}

// 适配器依赖的监督器最小端口
export interface LocalLlmProviderSupervisorPort {
  // 读取当前派生快照
  getSnapshot(): LocalLlmSnapshot;
  // 获取当前激活引擎的 HTTP 客户端，未就绪时为 null
  getHttpClient(): LocalLlmHttpClient | null;
  // 触发模型加载
  loadInstance(request: LocalLlmLoadRequest): Promise<LocalLlmSupervisorOperationResult>;
  // 订阅快照变化
  subscribe(listener: (snapshot: LocalLlmSnapshot) => void): () => void;
  // 刷新引擎实例状态，供加载轮询使用
  refreshInstances?: () => Promise<LocalLlmSupervisorOperationResult>;
}

// 适配器可注入的计时器端口
export interface LocalLlmProviderAdapterClock {
  // 当前时间戳（毫秒）
  now(): number;
  // 创建超时计时器
  setTimeout(callback: () => void, ms: number): unknown;
  // 清除超时计时器
  clearTimeout(handle: unknown): void;
}

// 适配器构造参数
export interface LocalLlmProviderAdapterOptions {
  // 监督器端口
  supervisor: LocalLlmProviderSupervisorPort;
  // 可注入计时器
  clock?: LocalLlmProviderAdapterClock;
  // 冷启动默认加载预设
  defaultPreset?: LocalLlmLoadPreset;
  // 加载期间的实例状态轮询间隔（毫秒）
  pollIntervalMs?: number;
}

// 冷启动就绪等待的调用参数
export interface LocalLlmEnsureReadyInput {
  // 模型 ID
  modelId: string;
  // 调用方取消信号
  signal?: AbortSignal;
  // 按模型覆盖的就绪等待阈值（毫秒）
  readinessTimeoutMs?: number | null;
}

// 默认计时器实现
const defaultClock: LocalLlmProviderAdapterClock = {
  now: () => Date.now(),
  setTimeout: (callback, ms) => setTimeout(callback, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

// 本地 LLM 供应商的统一稳定错误
export class LocalLlmProviderError extends Error {
  // 稳定故障对象，仅供主进程诊断
  readonly fault: LocalLlmFault;
  // HTTP 状态码，网关据此返回 503
  readonly status: number;

  constructor(fault: LocalLlmFault, status = 503) {
    super(localLlmUserMessageForFault(fault.code));
    this.name = 'LocalLlmProviderError';
    this.fault = fault;
    this.status = status;
  }
}

// 构造统一不可用错误
export function createLocalLlmUnavailableError(
  code: LocalLlmFaultCode,
  detail: Record<string, string | number | boolean> | null = null,
): LocalLlmProviderError {
  return new LocalLlmProviderError(createLocalLlmFault({ code, detail }));
}

// 判断错误是否为本地 LLM 统一错误
export function isLocalLlmProviderError(error: unknown): error is LocalLlmProviderError {
  return error instanceof LocalLlmProviderError;
}

// 单次共享就绪等待记录
interface PendingReadiness {
  // 共享就绪承诺
  promise: Promise<LocalLlmProviderConnection>;
  // 以统一错误取消本次共享等待
  cancel: (error: LocalLlmProviderError) => void;
}

// 判断模型 ID 是否为空
function isUsableModelId(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

// 本地 LLM 供应商适配器
export class LocalLlmProviderAdapter {
  // 监督器端口
  private readonly supervisor: LocalLlmProviderSupervisorPort;
  // 计时器
  private readonly clock: LocalLlmProviderAdapterClock;
  // 默认加载预设
  private readonly defaultPreset: LocalLlmLoadPreset;
  // 加载期间的实例状态轮询间隔（毫秒）
  private readonly pollIntervalMs: number;
  // 按模型去重的在途就绪等待
  private readonly pending = new Map<string, PendingReadiness>();
  // 正在等待加载的模型集合
  private readonly loadingModels = new Set<string>();
  // 是否已释放
  private disposed = false;

  constructor(options: LocalLlmProviderAdapterOptions) {
    this.supervisor = options.supervisor;
    this.clock = options.clock ?? defaultClock;
    this.defaultPreset = options.defaultPreset ?? {};
    this.pollIntervalMs = options.pollIntervalMs ?? 500;
  }

  // 读取当前模型目录
  getModelCatalog(): LocalLlmModelSummary[] {
    return this.supervisor.getSnapshot().models;
  }

  // 判断模型是否存在于当前目录
  hasModel(modelId: string): boolean {
    if (!isUsableModelId(modelId)) {
      return false;
    }
    return this.supervisor.getSnapshot().models.some((model) => model.id === modelId);
  }

  // 判断指定模型是否正在等待冷启动
  isLoading(modelId: string): boolean {
    return this.loadingModels.has(modelId);
  }

  // 返回模型展示名称；本地供应商统一展示为“本地 LLM”
  getProviderLabel(): string {
    return '本地 LLM';
  }

  // 读取供应商标识
  getProviderId(): typeof LOCAL_LLM_PROVIDER_ID {
    return LOCAL_LLM_PROVIDER_ID;
  }

  /**
   * 确保指定模型就绪，并返回当前连接信息。
   * 同一模型的并发调用共享一次就绪等待与一次加载触发；单个等待者取消不影响其他等待者。
   */
  async ensureModelReady(input: LocalLlmEnsureReadyInput): Promise<LocalLlmProviderConnection> {
    const { modelId, signal } = input;
    if (!isUsableModelId(modelId)) {
      throw createLocalLlmUnavailableError('model_not_found', { reason: 'invalid_model_id' });
    }
    if (this.disposed) {
      throw createLocalLlmUnavailableError('engine_unavailable', { reason: 'adapter_disposed' });
    }
    const readinessTimeoutMs = resolveLocalLlmReadinessTimeoutMs(input.readinessTimeoutMs);
    // 先同步检查当前快照，已就绪时无需进入共享等待
    const immediate = this.tryResolveConnection(modelId);
    if (immediate !== null) {
      return immediate;
    }
    // 复用同一模型的共享等待
    let pending = this.pending.get(modelId);
    if (!pending) {
      pending = this.startReadiness(modelId, readinessTimeoutMs);
    }
    return this.awaitWithCallerControl(pending.promise, signal, readinessTimeoutMs);
  }

  // 释放适配器并取消全部在途等待
  dispose(): void {
    this.disposed = true;
    for (const pending of [...this.pending.values()]) {
      pending.cancel(
        createLocalLlmUnavailableError('engine_unavailable', { reason: 'adapter_disposed' }),
      );
    }
    this.pending.clear();
    this.loadingModels.clear();
  }

  // 尝试从当前快照与客户端解析出可直接使用的连接
  private tryResolveConnection(modelId: string): LocalLlmProviderConnection | null {
    const snapshot = this.supervisor.getSnapshot();
    if (snapshot.managerState !== 'ready') {
      if (snapshot.managerState === 'unconfigured') {
        throw createLocalLlmUnavailableError('module_not_configured', { reason: 'not_configured' });
      }
      throw createLocalLlmUnavailableError('engine_unavailable', { reason: 'not_ready' });
    }
    const model = snapshot.models.find((item) => item.id === modelId);
    if (!model) {
      throw createLocalLlmUnavailableError('model_not_found', { reason: 'model_missing' });
    }
    const instance = snapshot.instances.find(
      (item) => item.modelId === modelId && READY_INSTANCE_STATES.has(item.state),
    );
    if (!instance) {
      return null;
    }
    const client = this.supervisor.getHttpClient();
    if (!client) {
      throw createLocalLlmUnavailableError('engine_unavailable', { reason: 'client_missing' });
    }
    return this.buildConnection(modelId, client, model);
  }

  // 组装对网关暴露的连接信息
  private buildConnection(
    modelId: string,
    client: LocalLlmHttpClient,
    model: LocalLlmModelSummary,
  ): LocalLlmProviderConnection {
    const connection: LocalLlmGatewayConnectionInfo = client.getGatewayConnection();
    return {
      baseUrl: `${connection.baseUrl}/v1`,
      token: connection.token,
      modelId,
      capabilities: model.capabilities,
      contextLength: model.contextLength,
    };
  }

  // 启动指定模型的共享就绪等待
  private startReadiness(modelId: string, readinessTimeoutMs: number): PendingReadiness {
    // 共享承诺的成功结算函数
    let resolveShared!: (value: LocalLlmProviderConnection) => void;
    // 共享承诺的失败结算函数
    let rejectShared!: (reason: unknown) => void;
    // 共享承诺
    const promise = new Promise<LocalLlmProviderConnection>((resolve, reject) => {
      resolveShared = resolve;
      rejectShared = reject;
    });
    // 是否已经结算，避免重复清理
    let finished = false;
    // 取消共享等待的定时器句柄
    let timeoutHandle: unknown = null;
    // 取消监督器订阅的函数
    let unsubscribe: (() => void) | null = null;
    // 加载期间的实例状态轮询句柄
    let pollHandle: unknown = null;
    // 清理定时器与订阅
    const cleanup = (): void => {
      if (timeoutHandle !== null) {
        this.clock.clearTimeout(timeoutHandle);
        timeoutHandle = null;
      }
      if (pollHandle !== null) {
        this.clock.clearTimeout(pollHandle);
        pollHandle = null;
      }
      if (unsubscribe !== null) {
        unsubscribe();
        unsubscribe = null;
      }
      this.loadingModels.delete(modelId);
      if (this.pending.get(modelId)?.promise === promise) {
        this.pending.delete(modelId);
      }
    };
    // 以统一错误结束共享等待
    const cancel = (error: LocalLlmProviderError): void => {
      if (finished) {
        return;
      }
      finished = true;
      cleanup();
      rejectShared(error);
    };
    // 成功结束共享等待
    const succeed = (connection: LocalLlmProviderConnection): void => {
      if (finished) {
        return;
      }
      finished = true;
      cleanup();
      resolveShared(connection);
    };
    // 依据最新快照判断是否可以结束等待
    const evaluate = (): void => {
      if (finished) {
        return;
      }
      const snapshot = this.supervisor.getSnapshot();
      if (snapshot.managerState !== 'ready') {
        cancel(
          createLocalLlmUnavailableError(
            snapshot.managerState === 'unconfigured' ? 'module_not_configured' : 'engine_unavailable',
            { reason: 'engine_not_ready' },
          ),
        );
        return;
      }
      const model = snapshot.models.find((item) => item.id === modelId);
      if (!model) {
        cancel(createLocalLlmUnavailableError('model_not_found', { reason: 'model_removed' }));
        return;
      }
      const failed = snapshot.instances.find(
        (item) => item.modelId === modelId && item.state === 'faulted',
      );
      if (failed) {
        cancel(createLocalLlmUnavailableError('model_load_failed', { reason: 'instance_faulted' }));
        return;
      }
      const ready = snapshot.instances.find(
        (item) => item.modelId === modelId && READY_INSTANCE_STATES.has(item.state),
      );
      if (!ready) {
        return;
      }
      const client = this.supervisor.getHttpClient();
      if (!client) {
        cancel(createLocalLlmUnavailableError('engine_unavailable', { reason: 'client_missing' }));
        return;
      }
      succeed(this.buildConnection(modelId, client, model));
    };
    // 安排下一次实例状态刷新，直到就绪或超时
    const schedulePoll = (): void => {
      if (finished || pollHandle !== null) {
        return;
      }
      const refresh = this.supervisor.refreshInstances;
      if (!refresh) {
        return;
      }
      pollHandle = this.clock.setTimeout(() => {
        pollHandle = null;
        if (finished) {
          return;
        }
        void refresh
          .call(this.supervisor)
          .then(
            () => {
              if (finished) {
                return;
              }
              evaluate();
              schedulePoll();
            },
            () => {
              schedulePoll();
            },
          );
      }, this.pollIntervalMs);
    };
    this.pending.set(modelId, { promise, cancel });
    this.loadingModels.add(modelId);
    // 先订阅快照，避免加载事件早于订阅丢失
    unsubscribe = this.supervisor.subscribe(() => evaluate());
    // 共享就绪等待的兜底超时
    timeoutHandle = this.clock.setTimeout(() => {
      cancel(createLocalLlmUnavailableError('model_load_timeout', { reason: 'readiness_timeout' }));
    }, readinessTimeoutMs);
    // 触发一次加载；加载过程中的状态继续由快照订阅驱动
    void this.triggerLoad(modelId, readinessTimeoutMs).then(
      (result) => {
        if (finished) {
          return;
        }
        if (result.fault) {
          // 若快照已经显示加载中或已就绪，则有请求超时等非致命故障时继续等待
          const snapshot = this.supervisor.getSnapshot();
          const loading = snapshot.instances.some(
            (item) =>
              item.modelId === modelId &&
              (READY_INSTANCE_STATES.has(item.state) ||
                item.state === 'queued' ||
                item.state === 'loading' ||
                item.state === 'warming_up'),
          );
          if (!loading) {
            cancel(new LocalLlmProviderError(result.fault));
          } else {
            schedulePoll();
          }
          return;
        }
        evaluate();
        schedulePoll();
      },
      () => {
        cancel(createLocalLlmUnavailableError('model_load_failed', { reason: 'load_threw' }));
      },
    );
    evaluate();
    // 防御性返回：evaluate 可能已同步结算
    return { promise, cancel };
  }

  // 通过监督器触发一次模型加载
  private async triggerLoad(
    modelId: string,
    readinessTimeoutMs: number,
  ): Promise<LocalLlmSupervisorOperationResult> {
    try {
      return await this.supervisor.loadInstance({
        modelId,
        preset: { ...this.defaultPreset, readinessTimeoutMs },
      });
    } catch {
      return {
        snapshot: this.supervisor.getSnapshot(),
        fault: createLocalLlmFault({
          code: 'model_load_failed',
          detail: { reason: 'load_threw' },
        }),
      };
    }
  }

  // 以调用方自己的取消信号与超时等待共享承诺
  private async awaitWithCallerControl(
    promise: Promise<LocalLlmProviderConnection>,
    signal: AbortSignal | undefined,
    readinessTimeoutMs: number,
  ): Promise<LocalLlmProviderConnection> {
    if (signal?.aborted) {
      throw new LocalLlmProviderError(createLocalLlmFault({ code: 'chat_cancelled' }));
    }
    return new Promise<LocalLlmProviderConnection>((resolve, reject) => {
      // 调用方等待是否已经结束
      let settled = false;
      // 调用方超时计时器
      const timer = this.clock.setTimeout(() => {
        finish();
        reject(
          new LocalLlmProviderError(
            createLocalLlmFault({
              code: 'model_load_timeout',
              detail: { reason: 'readiness_timeout' },
            }),
          ),
        );
      }, readinessTimeoutMs);
      // 清理调用方监听
      const finish = (): void => {
        if (settled) {
          return;
        }
        settled = true;
        this.clock.clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
      };
      // 调用方取消时只结束自己的等待
      const onAbort = (): void => {
        finish();
        reject(new LocalLlmProviderError(createLocalLlmFault({ code: 'chat_cancelled' })));
      };
      if (signal) {
        signal.addEventListener('abort', onAbort, { once: true });
      }
      promise.then(
        (connection) => {
          if (settled) {
            return;
          }
          finish();
          resolve(connection);
        },
        (error: unknown) => {
          if (settled) {
            return;
          }
          finish();
          if (error instanceof LocalLlmProviderError) {
            reject(error);
            return;
          }
          reject(
            new LocalLlmProviderError(
              createLocalLlmFault({ code: 'engine_unavailable', detail: { reason: 'readiness_failed' } }),
            ),
          );
        },
      );
    });
  }
}

// 统一不可用文案导出，便于网关错误响应直接引用
export { LOCAL_LLM_UNAVAILABLE_MESSAGE };
