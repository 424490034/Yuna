/**
 * 本地 LLM 引擎主进程监督器。
 *
 * 负责模块启动、握手、健康检查、能力校验、启动锁接管、模块原子切换、崩溃观察与退出清理。
 * 启动与切换共用串行队列，同一模块的并发启动复用同一个在途 Promise；
 * 令牌只通过环境变量传给引擎并保存在权限收紧的运行时锁文件中，不进入快照、日志或命令行。
 */

import { randomBytes } from 'node:crypto';
import { promises as fs } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { createInterface } from 'node:readline';
import { aiLogger } from '../logger';
import {
  LOCAL_LLM_ENV_DATA_DIR,
  LOCAL_LLM_ENV_TOKEN,
  LOCAL_LLM_FAULT_CODES,
  LOCAL_LLM_PROTOCOL_VERSION,
  LOCAL_LLM_UNAVAILABLE_MESSAGE,
  createLocalLlmFault,
  type LocalLlmCapabilitiesResponse,
  type LocalLlmDiagnosticDetail,
  type LocalLlmEstimateResponse,
  type LocalLlmFault,
  type LocalLlmFaultCode,
  type LocalLlmHandshake,
  type LocalLlmHealthResponse,
  type LocalLlmInstanceInfo,
  type LocalLlmInstanceState,
  type LocalLlmInstanceSnapshot,
  type LocalLlmLoadRequest,
  type LocalLlmManagerState,
  type LocalLlmModelRecord,
  type LocalLlmModelSummary,
  type LocalLlmModuleManifest,
  type LocalLlmModuleSummary,
  type LocalLlmScanRequest,
  type LocalLlmSnapshot,
  type LocalLlmResult,
  type LocalLlmUnloadResponse,
} from '../../../shared/localLlm/contracts';
import {
  parseLocalLlmHandshakeLine,
  validateLocalLlmLoadRequest,
  validateLocalLlmUnloadRequest,
} from '../../../shared/localLlm/validation';
import {
  LocalLlmHttpClient,
  type LocalLlmRequestOptions,
} from './LocalLlmHttpClient';
import {
  LOCAL_LLM_STARTUP_LOCK_FILE_NAME,
  LocalLlmStartupLock,
  type LocalLlmStartupLockRecord,
} from './LocalLlmStartupLock';
import {
  LocalLlmProcessTree,
  isLocalLlmProcessAlive,
  terminateLocalLlmProcessTree,
  type LocalLlmProcessTreeHandle,
  type LocalLlmProcessTreeStartInput,
} from './LocalLlmProcessTree';

// 默认握手超时（毫秒）
const DEFAULT_HANDSHAKE_TIMEOUT_MS = 30000;

// 默认单次健康探测超时（毫秒）
const DEFAULT_HEALTH_TIMEOUT_MS = 2000;

// 默认健康探测次数
const DEFAULT_HEALTH_ATTEMPTS = 10;

// 默认健康失败后重试间隔（毫秒）
const DEFAULT_HEALTH_RETRY_DELAY_MS = 250;

// 默认接管或健康探测尝试次数
const DEFAULT_TAKEOVER_ATTEMPTS = 3;

// 默认能力查询超时（毫秒）
const DEFAULT_CAPABILITIES_TIMEOUT_MS = 5000;

// 默认普通管理请求超时（毫秒）
const DEFAULT_REQUEST_TIMEOUT_MS = 10000;

// 默认终止等待上限（毫秒）
const DEFAULT_TERMINATE_TIMEOUT_MS = 5000;

// 启动器默认输出：直接以模块入口作为可执行文件
const defaultBuildLaunchPlan = (input: LocalLlmLaunchPlanInput): LocalLlmLaunchPlan => ({
  command: input.module.entrypointPath,
  args: [],
});

// 默认令牌生成：32 字节随机数的十六进制文本
const defaultGenerateToken = (): string => randomBytes(32).toString('hex');

// 默认日志接收器
const defaultLogger = (): void => undefined;

// 模块来源：与已解析模块的结构化子集兼容，只保留启动所需字段
export interface LocalLlmSupervisorModuleSource {
  // 模块根目录绝对路径
  readonly moduleRoot: string;
  // 模块入口绝对路径
  readonly entrypointPath: string;
  // 模式清单原始字节的 sha256
  readonly manifestSha256: string;
  // 模块身份与平台信息
  readonly manifest: Pick<
    LocalLlmModuleManifest,
    'moduleId' | 'moduleVersion' | 'platform' | 'arch' | 'hostProtocol'
  >;
}

// 启动器输出
export interface LocalLlmLaunchPlan {
  // 可执行文件路径
  readonly command: string;
  // 命令行参数，禁止包含令牌
  readonly args: readonly string[];
}

// 启动器输入
export interface LocalLlmLaunchPlanInput {
  // 已校验的模块来源
  readonly module: LocalLlmSupervisorModuleSource;
  // 数据目录，仅通过环境变量传给引擎
  readonly dataDir: string;
}

// 监督器超时与重试参数
export interface LocalLlmSupervisorTimings {
  // 握手超时（毫秒）
  handshakeTimeoutMs?: number;
  // 单次健康探测超时（毫秒）
  healthTimeoutMs?: number;
  // 健康探测次数
  healthAttempts?: number;
  // 健康重试间隔（毫秒）
  healthRetryDelayMs?: number;
  // 接管已有引擎时的健康探测次数
  takeoverAttempts?: number;
  // 能力查询超时（毫秒）
  capabilitiesTimeoutMs?: number;
  // 普通管理请求超时（毫秒）
  requestTimeoutMs?: number;
  // 终止等待上限（毫秒）
  terminateTimeoutMs?: number;
}

// 监督器日志条目，detail 只允许安全诊断键值
export interface LocalLlmSupervisorLogEntry {
  // 日志级别
  level: 'info' | 'warn' | 'error';
  // 事件名
  event: string;
  // 结构化诊断详情，不含令牌
  detail: LocalLlmDiagnosticDetail | null;
}

// 监督器构造参数，所有运行时依赖均可注入
export interface LocalLlmSupervisorOptions {
  // 用户数据目录
  userDataDir: string;
  // 引擎数据目录，缺省为 <userDataDir>/local-llm/data
  dataDir?: string;
  // 启动锁文件路径，缺省为 <userDataDir>/local-llm/local-llm-startup.lock.json
  lockFilePath?: string;
  // 启动锁实例，测试可注入
  startupLock?: LocalLlmStartupLock;
  // 进程树启动器
  createProcessTree?: (input: LocalLlmProcessTreeStartInput) => Promise<LocalLlmProcessTreeHandle>;
  // HTTP 客户端工厂
  createHttpClient?: (input: { port: number; token: string }) => LocalLlmHttpClient;
  // 启动器计划
  buildLaunchPlan?: (input: LocalLlmLaunchPlanInput) => LocalLlmLaunchPlan;
  // 被接管引擎的进程树终止实现
  terminateAdoptedProcessTree?: (pid: number) => Promise<boolean>;
  // 进程存活探测
  isProcessAlive?: (pid: number) => boolean;
  // 时钟
  now?: () => Date;
  // 令牌生成器
  generateToken?: () => string;
  // 超时与重试参数
  timings?: LocalLlmSupervisorTimings;
  // 结构化日志接收器，禁止把令牌写入日志
  logger?: (entry: LocalLlmSupervisorLogEntry) => void;
}

// 管理操作结果：始终携带最新快照，fault 为 null 表示成功
export interface LocalLlmSupervisorOperationResult {
  // 最新派生快照
  readonly snapshot: LocalLlmSnapshot;
  // 失败时的稳定故障
  readonly fault: LocalLlmFault | null;
}

// 快照订阅回调
export type LocalLlmSnapshotListener = (snapshot: LocalLlmSnapshot) => void;

// 期望的超时参数
type ResolvedSupervisorTimings = Required<LocalLlmSupervisorTimings>;

// 已激活引擎句柄
interface LocalLlmEngineRecord {
  // 内部递增编号
  id: number;
  // 模块来源
  module: LocalLlmSupervisorModuleSource;
  // 本次启动的运行时令牌
  token: string;
  // 引擎监听端口
  port: number;
  // 引擎进程 pid
  pid: number;
  // 鉴权 HTTP 客户端
  client: LocalLlmHttpClient;
  // 自建进程树句柄；接管时为空
  tree: LocalLlmProcessTreeHandle | null;
  // 启动锁记录
  lockRecord: LocalLlmStartupLockRecord;
  // 是否拥有当前锁文件
  ownsLock: boolean;
  // 是否来自接管
  adopted: boolean;
  // 已校验的能力信息
  capabilities: LocalLlmCapabilitiesResponse;
  // 是否正在主动停止
  stopping: boolean;
  // 接管引擎的退出轮询计时器
  monitorTimer: NodeJS.Timeout | null;
}

// 引擎启动结果
type LocalLlmLaunchResult =
  | { ok: true; engine: LocalLlmEngineRecord }
  | { ok: false; fault: LocalLlmFault };

// 可取消等待；取消时返回 false
function delayWithSignal(ms: number, signal: AbortSignal): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    if (signal.aborted) {
      resolve(false);
      return;
    }
    const onAbort = (): void => {
      clearTimeout(timer);
      resolve(false);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve(true);
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

// 计算模块身份键
function moduleIdentityKey(module: LocalLlmSupervisorModuleSource): string {
  return [
    module.manifest.moduleId,
    module.manifest.moduleVersion,
    module.manifestSha256,
    module.entrypointPath,
  ].join('|');
}

// 判断进程树的标准输出是否已经关闭
function isStdoutClosed(tree: LocalLlmProcessTreeHandle | null): boolean {
  if (tree === null || tree.stdout === null) {
    return false;
  }
  return tree.stdout.destroyed || tree.stdout.readableEnded;
}

// 校验模块来源的基本结构，详细文件校验由模块边界层负责
function validateModuleSource(module: LocalLlmSupervisorModuleSource): LocalLlmFault | null {
  const { manifest } = module;
  const invalid =
    typeof module.moduleRoot !== 'string' ||
    module.moduleRoot.length === 0 ||
    !isAbsolute(module.moduleRoot) ||
    typeof module.entrypointPath !== 'string' ||
    module.entrypointPath.length === 0 ||
    !isAbsolute(module.entrypointPath) ||
    typeof module.manifestSha256 !== 'string' ||
    module.manifestSha256.length === 0 ||
    typeof manifest.moduleId !== 'string' ||
    manifest.moduleId.length === 0 ||
    typeof manifest.moduleVersion !== 'string' ||
    manifest.moduleVersion.length === 0;
  if (invalid) {
    return createLocalLlmFault({
      code: 'module_selection_invalid',
      detail: { reason: 'invalid_module_source' },
    });
  }
  return null;
}

// 构造快照中的模块摘要
function buildModuleSummary(module: LocalLlmSupervisorModuleSource): LocalLlmModuleSummary {
  return {
    moduleId: module.manifest.moduleId,
    moduleVersion: module.manifest.moduleVersion,
    platform: module.manifest.platform,
    arch: module.manifest.arch,
    hostProtocol: {
      min: module.manifest.hostProtocol.min,
      max: module.manifest.hostProtocol.max,
    },
  };
}

// 判断实例当前是否可安全卸载
function canUnloadInstance(state: LocalLlmInstanceState, activeRequests: number): boolean {
  return (
    activeRequests === 0 && (state === 'ready' || state === 'idle' || state === 'faulted')
  );
}

// 构造快照中的实例摘要
function buildInstanceSnapshot(instance: LocalLlmInstanceInfo): LocalLlmInstanceSnapshot {
  return {
    id: instance.id,
    modelId: instance.modelId,
    state: instance.state,
    backend: instance.backend,
    progress: instance.progress,
    activeRequests: instance.activeRequests,
    queuedRequests: instance.queuedRequests,
    loadedAt: instance.loadedAt,
    lastUsedAt: instance.lastUsedAt,
    canUnload: canUnloadInstance(instance.state, instance.activeRequests),
  };
}

// 构造快照中的模型摘要
function buildModelSummary(
  record: LocalLlmModelRecord,
  instance: LocalLlmInstanceInfo | null,
): LocalLlmModelSummary {
  return {
    id: record.id,
    displayName: record.displayName,
    family: record.family,
    quantization: record.quantization,
    parameterCount: record.parameterCount,
    contextLength: record.contextLength,
    sizeBytes: record.sizeBytes,
    capabilities: record.capabilities,
    resources: {
      hasPrimary: true,
      primaryFile: record.pairing.primary.file,
      hasMmproj: record.pairing.mmproj !== null,
      hasDraft: record.pairing.draft !== null,
      loraCount: record.pairing.lora.length,
      mmprojFile: record.pairing.mmproj?.file ?? null,
      draftFile: record.pairing.draft?.file ?? null,
      loraFiles: record.pairing.lora.map((item) => item.file),
      loraDetails: record.pairing.lora.map((item) => ({
        file: item.file,
        architecture: item.architecture ?? null,
        loraAlpha: item.loraAlpha ?? null,
        baseModel: item.baseModel ?? null,
      })),
    },
    estimatedMemoryBytes: record.estimatedMemoryBytes,
    loadable: record.loadable,
    instanceId: instance?.id ?? null,
    instanceState: instance?.state ?? null,
  };
}

// 本地 LLM 引擎监督器
export class LocalLlmSupervisor {
  // 数据目录
  private readonly dataDir: string;
  // 启动锁
  private readonly startupLock: LocalLlmStartupLock;
  // 进程树启动器
  private readonly createProcessTree: (
    input: LocalLlmProcessTreeStartInput,
  ) => Promise<LocalLlmProcessTreeHandle>;
  // HTTP 客户端工厂
  private readonly createHttpClient: (input: { port: number; token: string }) => LocalLlmHttpClient;
  // 启动计划生成器
  private readonly buildLaunchPlan: (input: LocalLlmLaunchPlanInput) => LocalLlmLaunchPlan;
  // 被接管引擎的终止实现
  private readonly terminateAdoptedProcessTree: (pid: number) => Promise<boolean>;
  // 进程存活探测
  private readonly isProcessAlive: (pid: number) => boolean;
  // 时钟
  private readonly now: () => Date;
  // 令牌生成器
  private readonly generateToken: () => string;
  // 超时与重试参数
  private readonly timings: ResolvedSupervisorTimings;
  // 日志接收器
  private readonly logger: (entry: LocalLlmSupervisorLogEntry) => void;
  // 快照版本号
  private revision = 0;
  // 管理器状态
  private managerState: LocalLlmManagerState = 'unconfigured';
  // 当前配置的模块
  private configuredModule: LocalLlmSupervisorModuleSource | null = null;
  // 当前能力信息
  private capabilities: LocalLlmCapabilitiesResponse | null = null;
  // 当前模型记录缓存
  private models: LocalLlmModelRecord[] = [];
  // 当前实例缓存
  private instances: LocalLlmInstanceInfo[] = [];
  // 当前激活引擎
  private active: LocalLlmEngineRecord | null = null;
  // 自定义 llama.cpp 构建中的 llama-server 路径（下次启动生效）
  private llamaServerPath: string | null = null;
  // 快照缓存
  private cachedSnapshot: LocalLlmSnapshot | null = null;
  // 快照订阅者集合
  private readonly listeners = new Set<LocalLlmSnapshotListener>();
  // 最近一次故障，仅主进程内部使用
  private lastFault: LocalLlmFault | null = null;
  // 串行操作队列尾部
  private chain: Promise<void> = Promise.resolve();
  // 全部在途操作的中止控制器
  private readonly controllers = new Set<AbortController>();
  // 当前执行中操作的中止控制器
  private currentAbort: AbortController | null = null;
  // 是否正在停止
  private stopRequested = false;
  // 同一模块的并发启动 Promise
  private activeStart: {
    key: string;
    promise: Promise<LocalLlmSupervisorOperationResult>;
  } | null = null;
  // 引擎句柄递增编号
  private engineSequence = 0;

  // 解析依赖并设置默认值
  constructor(options: LocalLlmSupervisorOptions) {
    this.dataDir = options.dataDir ?? join(options.userDataDir, 'local-llm', 'data');
    const lockFilePath =
      options.lockFilePath ??
      join(options.userDataDir, 'local-llm', LOCAL_LLM_STARTUP_LOCK_FILE_NAME);
    this.startupLock = options.startupLock ?? new LocalLlmStartupLock({ lockFilePath });
    this.now = options.now ?? (() => new Date());
    this.generateToken = options.generateToken ?? defaultGenerateToken;
    this.buildLaunchPlan = options.buildLaunchPlan ?? defaultBuildLaunchPlan;
    this.logger = options.logger ?? defaultLogger;
    this.isProcessAlive = options.isProcessAlive ?? isLocalLlmProcessAlive;
    const requested = options.timings ?? {};
    this.timings = {
      handshakeTimeoutMs: requested.handshakeTimeoutMs ?? DEFAULT_HANDSHAKE_TIMEOUT_MS,
      healthTimeoutMs: requested.healthTimeoutMs ?? DEFAULT_HEALTH_TIMEOUT_MS,
      healthAttempts: requested.healthAttempts ?? DEFAULT_HEALTH_ATTEMPTS,
      healthRetryDelayMs: requested.healthRetryDelayMs ?? DEFAULT_HEALTH_RETRY_DELAY_MS,
      takeoverAttempts: requested.takeoverAttempts ?? DEFAULT_TAKEOVER_ATTEMPTS,
      capabilitiesTimeoutMs: requested.capabilitiesTimeoutMs ?? DEFAULT_CAPABILITIES_TIMEOUT_MS,
      requestTimeoutMs: requested.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS,
      terminateTimeoutMs: requested.terminateTimeoutMs ?? DEFAULT_TERMINATE_TIMEOUT_MS,
    };
    this.createHttpClient =
      options.createHttpClient ??
      ((input: { port: number; token: string }) =>
        new LocalLlmHttpClient({
          port: input.port,
          token: input.token,
          defaultTimeoutMs: this.timings.requestTimeoutMs,
        }));
    this.createProcessTree =
      options.createProcessTree ??
      ((input: LocalLlmProcessTreeStartInput) =>
        LocalLlmProcessTree.start(input, {
          terminateTimeoutMs: this.timings.terminateTimeoutMs,
        }));
    this.terminateAdoptedProcessTree =
      options.terminateAdoptedProcessTree ??
      ((pid: number) =>
        terminateLocalLlmProcessTree({ pid, timeoutMs: this.timings.terminateTimeoutMs }));
  }

  // 订阅快照变化，返回退订函数
  subscribe(listener: LocalLlmSnapshotListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  // 读取最新派生快照
  getSnapshot(): LocalLlmSnapshot {
    if (this.cachedSnapshot === null) {
      this.cachedSnapshot = this.buildSnapshot();
    }
    return this.cachedSnapshot;
  }

  // 读取最近一次故障，仅供主进程诊断
  getLastFault(): LocalLlmFault | null {
    return this.lastFault;
  }

  // 获取当前激活引擎的 HTTP 客户端；未就绪时为 null
  getHttpClient(): LocalLlmHttpClient | null {
    return this.managerState === 'ready' ? (this.active?.client ?? null) : null;
  }

  // 设置自定义 llama-server 路径（下次启动引擎时生效）
  setLlamaServerPath(path: string | null): void {
    this.llamaServerPath = path;
  }

  // 获取当前激活引擎的最小运行时信息，不含令牌
  getActiveEngineInfo(): {
    pid: number;
    port: number;
    moduleId: string;
    adopted: boolean;
  } | null {
    const engine = this.active;
    if (engine === null) {
      return null;
    }
    return {
      pid: engine.pid,
      port: engine.port,
      moduleId: engine.module.manifest.moduleId,
      adopted: engine.adopted,
    };
  }

  // 应用模块配置：同模块就绪时直接返回，不同模块时走临时启动切换，未启动时走全新启动
  start(
    module: LocalLlmSupervisorModuleSource | null,
  ): Promise<LocalLlmSupervisorOperationResult> {
    if (module === null) {
      return this.reset();
    }
    const key = moduleIdentityKey(module);
    if (this.activeStart !== null && this.activeStart.key === key) {
      return this.activeStart.promise;
    }
    const promise = this.enqueue((signal) => this.applyModule(module, signal));
    this.activeStart = { key, promise };
    const clear = (): void => {
      if (this.activeStart !== null && this.activeStart.promise === promise) {
        this.activeStart = null;
      }
    };
    void promise.then(clear, clear);
    return promise;
  }

  // 切换模块：等价于应用新的模块配置
  switchModule(module: LocalLlmSupervisorModuleSource): Promise<LocalLlmSupervisorOperationResult> {
    return this.start(module);
  }

  // 清除模块配置并停止引擎
  reset(): Promise<LocalLlmSupervisorOperationResult> {
    return this.enqueue(async () => {
      await this.disposeActiveForStop();
      this.configuredModule = null;
      this.managerState = 'unconfigured';
      this.capabilities = null;
      this.models = [];
      this.instances = [];
      this.lastFault = null;
      this.publish();
      return { snapshot: this.getSnapshot(), fault: null };
    });
  }

  // 停止引擎：取消全部在途操作、终止进程树、删除自有锁并释放句柄
  async stop(): Promise<void> {
    this.stopRequested = true;
    for (const controller of this.controllers) {
      controller.abort();
    }
    await this.chain;
    await this.disposeActiveForStop();
    this.currentAbort = null;
    this.stopRequested = false;
  }

  // 重新拉取实例列表并刷新快照
  refreshInstances(): Promise<LocalLlmSupervisorOperationResult> {
    return this.enqueue(async (signal) => {
      const engine = this.active;
      if (engine === null || this.managerState !== 'ready') {
        return this.failOperation('engine_unavailable', { reason: 'not_ready' });
      }
      const result = await engine.client.instances({
        signal,
        timeoutMs: this.timings.requestTimeoutMs,
      });
      if (!result.ok) {
        return this.failOperation(result.fault.code, result.fault.detail);
      }
      if (this.active === engine) {
        this.instances = result.value.instances;
        this.publish();
      }
      return { snapshot: this.getSnapshot(), fault: null };
    });
  }

  // 重新扫描模型目录，并同步实例状态
  scanModels(request: LocalLlmScanRequest = {}): Promise<LocalLlmSupervisorOperationResult> {
    return this.enqueue(async (signal) => {
      const engine = this.active;
      if (engine === null || this.managerState !== 'ready') {
        return this.failOperation('engine_unavailable', { reason: 'not_ready' });
      }
      const result = await engine.client.scan({
        request,
        signal,
        timeoutMs: this.timings.requestTimeoutMs,
      });
      if (!result.ok) {
        return this.failOperation(result.fault.code, result.fault.detail);
      }
      if (this.active !== engine) {
        return { snapshot: this.getSnapshot(), fault: null };
      }
      this.models = result.value.models;
      const instances = await engine.client.instances({
        signal,
        timeoutMs: this.timings.requestTimeoutMs,
      });
      if (instances.ok && this.active === engine) {
        this.instances = instances.value.instances;
      }
      this.publish();
      return { snapshot: this.getSnapshot(), fault: null };
    });
  }

  // 请求加载模型实例并更新实例缓存
  loadInstance(request: LocalLlmLoadRequest): Promise<LocalLlmSupervisorOperationResult> {
    const validated = validateLocalLlmLoadRequest(request);
    if (!validated.ok) {
      return Promise.resolve(this.failOperation(validated.fault.code, validated.fault.detail));
    }
    return this.enqueue(async (signal) => {
      const engine = this.active;
      if (engine === null || this.managerState !== 'ready') {
        return this.failOperation('engine_unavailable', { reason: 'not_ready' });
      }
      const result = await engine.client.load(validated.value, {
        signal,
        timeoutMs: this.timings.requestTimeoutMs,
      });
      if (!result.ok) {
        return this.failOperation(result.fault.code, result.fault.detail);
      }
      if (this.active === engine) {
        const loaded = result.value.instance;
        const exists = this.instances.some((instance) => instance.id === loaded.id);
        this.instances = exists
          ? this.instances.map((instance) => (instance.id === loaded.id ? loaded : instance))
          : [...this.instances, loaded];
        this.publish();
      }
      return { snapshot: this.getSnapshot(), fault: null };
    });
  }

  // 按加载预设估算显存/内存占用，不创建实例
  async estimateMemory(
    request: LocalLlmLoadRequest,
  ): Promise<LocalLlmResult<LocalLlmEstimateResponse>> {
    const validated = validateLocalLlmLoadRequest(request);
    if (!validated.ok) {
      return validated;
    }
    const engine = this.active;
    if (engine === null || this.managerState !== 'ready') {
      return {
        ok: false,
        fault: createLocalLlmFault({
          code: LOCAL_LLM_FAULT_CODES.engineUnavailable,
          detail: { reason: 'not_ready' },
        }),
      };
    }
    return engine.client.estimate(validated.value, {
      timeoutMs: this.timings.requestTimeoutMs,
    });
  }

  // 请求卸载模型实例并重新拉取实例列表
  unloadInstance(input: {
    instanceId: string;
    force?: boolean;
  }): Promise<LocalLlmSupervisorOperationResult> {
    const validated = validateLocalLlmUnloadRequest({ force: input.force });
    if (!validated.ok) {
      return Promise.resolve(this.failOperation(validated.fault.code, validated.fault.detail));
    }
    if (typeof input.instanceId !== 'string' || input.instanceId.length === 0) {
      return Promise.resolve(
        this.failOperation('engine_request_invalid', { reason: 'invalid_instance_id' }),
      );
    }
    return this.enqueue(async (signal) => {
      const engine = this.active;
      if (engine === null || this.managerState !== 'ready') {
        return this.failOperation('engine_unavailable', { reason: 'not_ready' });
      }
      const unloaded: LocalLlmResult<LocalLlmUnloadResponse> = await engine.client.unload({
        instanceId: input.instanceId,
        request: validated.value,
        signal,
        timeoutMs: this.timings.requestTimeoutMs,
      });
      if (!unloaded.ok) {
        return this.failOperation(unloaded.fault.code, unloaded.fault.detail);
      }
      const instances = await engine.client.instances({
        signal,
        timeoutMs: this.timings.requestTimeoutMs,
      });
      if (this.active === engine) {
        if (instances.ok) {
          this.instances = instances.value.instances;
        } else {
          this.instances = this.instances.map((instance) =>
            instance.id === unloaded.value.instanceId
              ? { ...instance, state: unloaded.value.state }
              : instance,
          );
        }
        this.publish();
      }
      return { snapshot: this.getSnapshot(), fault: null };
    });
  }

  // 解析依赖并执行模块应用
  private async applyModule(
    module: LocalLlmSupervisorModuleSource,
    signal: AbortSignal,
  ): Promise<LocalLlmSupervisorOperationResult> {
    const invalid = validateModuleSource(module);
    if (invalid !== null) {
      if (this.active === null) {
        this.configuredModule = null;
        this.managerState = 'unavailable';
        this.capabilities = null;
        this.models = [];
        this.instances = [];
        this.publish();
      }
      return this.failOperation(invalid.code, invalid.detail);
    }
    if (
      this.active !== null &&
      this.managerState === 'ready' &&
      moduleIdentityKey(this.active.module) === moduleIdentityKey(module)
    ) {
      this.configuredModule = module;
      return { snapshot: this.getSnapshot(), fault: null };
    }
    if (this.active !== null) {
      return this.switchToModule(module, signal);
    }
    return this.startFresh(module, signal);
  }

  // 全新启动：校验、处理遗留锁、写锁、启动引擎并进入就绪
  private async startFresh(
    module: LocalLlmSupervisorModuleSource,
    signal: AbortSignal,
  ): Promise<LocalLlmSupervisorOperationResult> {
    this.configuredModule = module;
    this.managerState = 'validating';
    this.capabilities = null;
    this.models = [];
    this.instances = [];
    this.lastFault = null;
    this.publish();
    this.log('info', 'module_validating', {
      module_id: module.manifest.moduleId,
      module_version: module.manifest.moduleVersion,
    });

    // 读取遗留锁并尝试接管；另一实例仍在启动时等待其写入端口并健康就绪
    let lockBusy = false;
    for (let attempt = 1; attempt <= this.timings.takeoverAttempts; attempt += 1) {
      const existing = await this.startupLock.read();
      if (existing.state === 'missing') {
        break;
      }
      if (existing.state === 'invalid') {
        await this.startupLock.clear();
        break;
      }
      const adopted = await this.tryAdopt(existing.record, module, signal);
      if (adopted !== null) {
        return this.activateAdoptedEngine(adopted, signal);
      }
      if (signal.aborted) {
        return this.failStartupFromFault(
          createLocalLlmFault({ code: 'engine_unavailable', detail: { reason: 'aborted' } }),
        );
      }
      const stillStarting =
        existing.record.port === 0 && this.isProcessAlive(existing.record.pid);
      if (stillStarting) {
        if (attempt < this.timings.takeoverAttempts) {
          const waited = await delayWithSignal(this.timings.healthRetryDelayMs, signal);
          if (!waited) {
            return this.failStartupFromFault(
              createLocalLlmFault({ code: 'engine_unavailable', detail: { reason: 'aborted' } }),
            );
          }
          continue;
        }
        lockBusy = true;
        break;
      }
      this.log('warn', 'startup_lock_discarded', {
        pid: existing.record.pid,
        reason: 'not_adoptable',
      });
      await this.discardStartupLock(existing.record);
      break;
    }
    if (lockBusy) {
      return this.failStartup('startup_lock_failed', { reason: 'lock_busy' });
    }

    // 进入启动状态并准备数据目录
    this.managerState = 'starting';
    this.publish();
    try {
      await fs.mkdir(this.dataDir, { recursive: true });
    } catch {
      return this.failStartup('process_start_failed', { reason: 'data_dir_failed' });
    }

    // 生成令牌并原子创建锁
    const token = this.generateToken();
    const record: LocalLlmStartupLockRecord = {
      version: 1,
      pid: process.pid,
      port: 0,
      token,
      moduleId: module.manifest.moduleId,
      moduleVersion: module.manifest.moduleVersion,
      moduleKey: module.manifestSha256,
      moduleRoot: module.moduleRoot,
      entrypointPath: module.entrypointPath,
      startedAt: this.now().toISOString(),
    };
    let acquired = false;
    try {
      const acquiredResult = await this.startupLock.tryAcquire(record);
      acquired = acquiredResult.acquired;
      if (!acquiredResult.acquired && acquiredResult.existing.state === 'present') {
        const adopted = await this.tryAdopt(acquiredResult.existing.record, module, signal);
        if (adopted !== null) {
          return this.activateAdoptedEngine(adopted, signal);
        }
      }
    } catch {
      return this.failStartup('startup_lock_failed', { reason: 'lock_write_failed' });
    }
    if (!acquired) {
      return this.failStartup('startup_lock_failed', { reason: 'lock_busy' });
    }

    // 启动并等待握手、健康与能力校验通过
    const launched = await this.launchEngine({
      module,
      token,
      record,
      ownsLock: true,
      writeLock: true,
      signal,
    });
    if (!launched.ok) {
      await this.releaseLockQuietly(record);
      return this.failStartupFromFault(launched.fault);
    }
    const engine = launched.engine;
    if (isStdoutClosed(engine.tree)) {
      await this.disposeEngine(engine);
      return this.failStartupFromFault(
        createLocalLlmFault({ code: 'engine_exited', detail: { reason: 'stdout_closed' } }),
      );
    }
    this.active = engine;
    this.attachExitWatcher(engine);
    if (isStdoutClosed(engine.tree)) {
      this.handleEngineExit(engine, { code: null, signal: null });
      return { snapshot: this.getSnapshot(), fault: this.lastFault };
    }
    this.managerState = 'ready';
    this.capabilities = engine.capabilities;
    this.models = [];
    this.instances = [];
    this.lastFault = null;
    this.publish();
    await this.refreshEngineData(engine, signal);
    return { snapshot: this.getSnapshot(), fault: null };
  }

  // 临时启动新模块；成功后才替换激活引擎与配置并停止旧模块
  private async switchToModule(
    module: LocalLlmSupervisorModuleSource,
    signal: AbortSignal,
  ): Promise<LocalLlmSupervisorOperationResult> {
    const previous = this.active;
    if (previous === null) {
      return this.startFresh(module, signal);
    }
    const previousModels = this.models;
    const previousInstances = this.instances;
    this.log('info', 'module_switch_requested', {
      module_id: module.manifest.moduleId,
      module_version: module.manifest.moduleVersion,
    });
    try {
      await fs.mkdir(this.dataDir, { recursive: true });
    } catch {
      return this.keepPreviousEngine('process_start_failed', { reason: 'data_dir_failed' });
    }
    const token = this.generateToken();
    const record: LocalLlmStartupLockRecord = {
      version: 1,
      pid: process.pid,
      port: 0,
      token,
      moduleId: module.manifest.moduleId,
      moduleVersion: module.manifest.moduleVersion,
      moduleKey: module.manifestSha256,
      moduleRoot: module.moduleRoot,
      entrypointPath: module.entrypointPath,
      startedAt: this.now().toISOString(),
    };
    const launched = await this.launchEngine({
      module,
      token,
      record,
      ownsLock: false,
      writeLock: false,
      signal,
    });
    if (!launched.ok) {
      this.lastFault = launched.fault;
      this.log('warn', 'module_switch_failed', {
        fault_code: launched.fault.code,
        reason: 'new_module_failed',
      });
      return { snapshot: this.getSnapshot(), fault: launched.fault };
    }
    const next = launched.engine;
    if (isStdoutClosed(next.tree)) {
      await this.disposeEngine(next);
      return this.keepPreviousEngine('engine_exited', { reason: 'new_engine_exited' });
    }
    const nextRecord: LocalLlmStartupLockRecord = {
      ...next.lockRecord,
      pid: next.pid,
      port: next.port,
      startedAt: this.now().toISOString(),
    };
    try {
      await this.startupLock.replace(nextRecord);
    } catch {
      await this.disposeEngine(next);
      return this.keepPreviousEngine('startup_lock_failed', { reason: 'lock_replace_failed' });
    }
    next.lockRecord = nextRecord;
    next.ownsLock = true;

    // 原子切换：先安装新模块状态，再停止旧模块
    this.active = next;
    this.attachExitWatcher(next);
    if (isStdoutClosed(next.tree)) {
      this.handleEngineExit(next, { code: null, signal: null });
      await this.disposeEngine(next);
      this.active = previous;
      this.configuredModule = previous.module;
      this.managerState = 'ready';
      this.capabilities = previous.capabilities;
      this.models = previousModels;
      this.instances = previousInstances;
      try {
        await this.startupLock.replace(previous.lockRecord);
      } catch {
        // 旧锁恢复失败时仍保留旧引擎的运行时状态
      }
      this.publish();
      return this.keepPreviousEngine('engine_exited', { reason: 'new_engine_exited' });
    }
    this.configuredModule = module;
    this.managerState = 'ready';
    this.capabilities = next.capabilities;
    this.models = [];
    this.instances = [];
    this.lastFault = null;
    this.publish();
    await this.disposeEngine(previous);
    await this.refreshEngineData(next, signal);
    return { snapshot: this.getSnapshot(), fault: null };
  }

  // 切换失败但保留旧模块时返回当前快照与故障
  private keepPreviousEngine(
    code: LocalLlmFaultCode,
    detail: LocalLlmDiagnosticDetail,
  ): LocalLlmSupervisorOperationResult {
    const fault = createLocalLlmFault({ code, detail });
    this.lastFault = fault;
    this.log('warn', 'module_switch_failed', { fault_code: code, ...detail });
    return { snapshot: this.getSnapshot(), fault };
  }

  // 启动成功后接管已有引擎：声明锁所有权并监控进程存活
  private async activateAdoptedEngine(
    engine: LocalLlmEngineRecord,
    signal: AbortSignal,
  ): Promise<LocalLlmSupervisorOperationResult> {
    const claimRecord: LocalLlmStartupLockRecord = {
      ...engine.lockRecord,
      pid: engine.pid,
      port: engine.port,
      startedAt: this.now().toISOString(),
    };
    try {
      await this.startupLock.replace(claimRecord);
    } catch {
      return this.failStartup('startup_lock_failed', { reason: 'lock_claim_failed' });
    }
    engine.lockRecord = claimRecord;
    engine.ownsLock = true;
    this.active = engine;
    this.attachAdoptedMonitor(engine);
    this.managerState = 'ready';
    this.capabilities = engine.capabilities;
    this.models = [];
    this.instances = [];
    this.lastFault = null;
    this.publish();
    await this.refreshEngineData(engine, signal);
    return { snapshot: this.getSnapshot(), fault: null };
  }

  // 尝试接管锁中记录的引擎；不可接管时返回 null
  private async tryAdopt(
    record: LocalLlmStartupLockRecord,
    module: LocalLlmSupervisorModuleSource,
    signal: AbortSignal,
  ): Promise<LocalLlmEngineRecord | null> {
    if (record.port === 0 || record.pid <= 0) {
      return null;
    }
    if (
      record.moduleId !== module.manifest.moduleId ||
      record.moduleVersion !== module.manifest.moduleVersion ||
      record.moduleKey !== module.manifestSha256
    ) {
      return null;
    }
    if (!this.isProcessAlive(record.pid)) {
      return null;
    }
    const client = this.createHttpClient({ port: record.port, token: record.token });
    const health = await this.probeHealth({
      client,
      module,
      signal,
      attempts: this.timings.takeoverAttempts,
      timeoutMs: this.timings.healthTimeoutMs,
    });
    if (!health.ok) {
      return null;
    }
    const capabilities = await client.capabilities({
      signal,
      timeoutMs: this.timings.capabilitiesTimeoutMs,
    });
    if (!capabilities.ok) {
      return null;
    }
    if (capabilities.value.moduleVersion !== module.manifest.moduleVersion) {
      return null;
    }
    this.engineSequence += 1;
    this.log('info', 'engine_adopted', { pid: record.pid, port: record.port });
    return {
      id: this.engineSequence,
      module,
      token: record.token,
      port: record.port,
      pid: record.pid,
      client,
      tree: null,
      lockRecord: record,
      ownsLock: false,
      adopted: true,
      capabilities: capabilities.value,
      stopping: false,
      monitorTimer: null,
    };
  }

  // 丢弃不可接管的遗留锁；仅在 pid 仍存活且已确认是引擎进程树时终止它
  private async discardStartupLock(record: LocalLlmStartupLockRecord): Promise<void> {
    if (record.port !== 0 && this.isProcessAlive(record.pid)) {
      try {
        const terminated = await this.terminateAdoptedProcessTree(record.pid);
        if (!terminated) {
          this.log('warn', 'stale_engine_terminate_failed', { pid: record.pid });
        }
      } catch {
        this.log('warn', 'stale_engine_terminate_failed', { pid: record.pid });
      }
    }
    await this.startupLock.clear();
  }

  // 启动引擎并等待握手、健康、能力全部通过
  private async launchEngine(input: {
    module: LocalLlmSupervisorModuleSource;
    token: string;
    record: LocalLlmStartupLockRecord;
    ownsLock: boolean;
    writeLock: boolean;
    signal: AbortSignal;
  }): Promise<LocalLlmLaunchResult> {
    const { module, token, signal } = input;
    const plan = this.buildLaunchPlan({ module, dataDir: this.dataDir });
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      [LOCAL_LLM_ENV_TOKEN]: token,
      [LOCAL_LLM_ENV_DATA_DIR]: this.dataDir,
      ...(this.llamaServerPath
        ? { YUNA_LOCAL_LLM_LLAMA_SERVER: this.llamaServerPath }
        : {}),
      // 管理页允许同时加载多个不同模型；仍受引擎内存预算约束
      YUNA_LOCAL_LLM_MAX_ACTIVE_MODELS:
        process.env.YUNA_LOCAL_LLM_MAX_ACTIVE_MODELS ?? '4',
    };
    let tree: LocalLlmProcessTreeHandle;
    // info 启动阶段耗时打点：拆开进程拉起 / 握手 / health / capabilities，定位引擎就绪前的长延迟
    const spawnStartedAt = Date.now();
    try {
      tree = await this.createProcessTree({
        command: plan.command,
        args: plan.args,
        cwd: module.moduleRoot,
        env,
      });
    } catch {
      return {
        ok: false,
        fault: createLocalLlmFault({ code: 'process_spawn_failed' }),
      };
    }
    const spawnMs = Date.now() - spawnStartedAt;
    this.log('info', 'engine_spawned', { pid: tree.pid });
    tree.stderr?.resume();
    const fail = async (fault: LocalLlmFault): Promise<LocalLlmLaunchResult> => {
      try {
        await tree.terminate();
      } catch {
        // 终止失败时由 release 关闭作业句柄兜底
      }
      try {
        await tree.release();
      } catch {
        // 句柄已经释放
      }
      return { ok: false, fault };
    };
    if (signal.aborted) {
      return fail(
        createLocalLlmFault({ code: 'engine_unavailable', detail: { reason: 'aborted' } }),
      );
    }

    // 读取 stdout 单行握手
    const handshakeStartedAt = Date.now();
    const handshake = await this.readHandshake(tree, signal, this.timings.handshakeTimeoutMs);
    const handshakeMs = Date.now() - handshakeStartedAt;
    if (!handshake.ok) {
      return fail(handshake.fault);
    }
    if (handshake.value.moduleVersion !== module.manifest.moduleVersion) {
      return fail(
        createLocalLlmFault({
          code: 'engine_protocol_error',
          detail: { reason: 'module_version_mismatch' },
        }),
      );
    }
    if (signal.aborted) {
      return fail(
        createLocalLlmFault({ code: 'engine_unavailable', detail: { reason: 'aborted' } }),
      );
    }

    // 握手成功后补全锁中的 pid 与端口
    const record: LocalLlmStartupLockRecord = {
      ...input.record,
      pid: tree.pid,
      port: handshake.value.port,
    };
    if (input.writeLock && input.ownsLock) {
      try {
        await this.startupLock.replace(record);
      } catch {
        return fail(
          createLocalLlmFault({
            code: 'startup_lock_failed',
            detail: { reason: 'lock_update_failed' },
          }),
        );
      }
    }

    // 健康探测与能力校验
    const client = this.createHttpClient({ port: handshake.value.port, token });
    const healthStartedAt = Date.now();
    const health = await this.probeHealth({
      client,
      module,
      signal,
      attempts: this.timings.healthAttempts,
      timeoutMs: this.timings.healthTimeoutMs,
    });
    const healthMs = Date.now() - healthStartedAt;
    if (!health.ok) {
      return fail(health.fault);
    }
    const capabilitiesStartedAt = Date.now();
    const capabilities = await client.capabilities({
      signal,
      timeoutMs: this.timings.capabilitiesTimeoutMs,
    });
    const capabilitiesMs = Date.now() - capabilitiesStartedAt;
    if (!capabilities.ok) {
      return fail(capabilities.fault);
    }
    if (capabilities.value.moduleVersion !== module.manifest.moduleVersion) {
      return fail(
        createLocalLlmFault({
          code: 'engine_protocol_error',
          detail: { reason: 'module_version_mismatch' },
        }),
      );
    }
    this.log('info', 'engine_ready', { pid: tree.pid, port: handshake.value.port });
    aiLogger.info(
      `[local-llm-startup] 引擎就绪：spawn=${spawnMs}ms 握手=${handshakeMs}ms health=${healthMs}ms capabilities=${capabilitiesMs}ms`,
    );
    this.engineSequence += 1;
    return {
      ok: true,
      engine: {
        id: this.engineSequence,
        module,
        token,
        port: handshake.value.port,
        pid: tree.pid,
        client,
        tree,
        lockRecord: record,
        ownsLock: input.ownsLock,
        adopted: false,
        capabilities: capabilities.value,
        stopping: false,
        monitorTimer: null,
      },
    };
  }

  // 读取 stdout 首个非空行作为握手，响应超时、退出与取消
  private readHandshake(
    tree: LocalLlmProcessTreeHandle,
    signal: AbortSignal,
    timeoutMs: number,
  ): Promise<{ ok: true; value: LocalLlmHandshake } | { ok: false; fault: LocalLlmFault }> {
    return new Promise((resolve) => {
      const stdout = tree.stdout;
      if (stdout === null) {
        resolve({
          ok: false,
          fault: createLocalLlmFault({
            code: 'process_handshake_failed',
            detail: { reason: 'stdout_unavailable' },
          }),
        });
        return;
      }
      const reader = createInterface({ input: stdout, crlfDelay: Infinity });
      let settled = false;
      let timer: NodeJS.Timeout | null = null;
      const finish = (result: { ok: true; value: LocalLlmHandshake } | { ok: false; fault: LocalLlmFault }): void => {
        if (settled) {
          return;
        }
        settled = true;
        if (timer !== null) {
          clearTimeout(timer);
        }
        signal.removeEventListener('abort', onAbort);
        reader.off('line', onLine);
        reader.off('close', onClose);
        reader.close();
        if (result.ok) {
          stdout.resume();
        }
        resolve(result);
      };
      const onLine = (line: string): void => {
        if (line.trim().length === 0) {
          return;
        }
        finish(parseLocalLlmHandshakeLine(line));
      };
      const onClose = (): void => {
        finish({
          ok: false,
          fault: createLocalLlmFault({
            code: 'process_handshake_failed',
            detail: { reason: 'stdout_closed' },
          }),
        });
      };
      const onAbort = (): void => {
        finish({
          ok: false,
          fault: createLocalLlmFault({
            code: 'engine_unavailable',
            detail: { reason: 'aborted' },
          }),
        });
      };
      timer = setTimeout(() => {
        finish({
          ok: false,
          fault: createLocalLlmFault({
            code: 'process_handshake_timeout',
            detail: { reason: 'handshake_timeout' },
          }),
        });
      }, timeoutMs);
      reader.on('line', onLine);
      reader.on('close', onClose);
      signal.addEventListener('abort', onAbort, { once: true });
      if (signal.aborted) {
        onAbort();
        return;
      }
      void tree.exited.then(() => {
        finish({
          ok: false,
          fault: createLocalLlmFault({
            code: 'engine_exited',
            detail: { reason: 'exited_before_handshake' },
          }),
        });
      });
    });
  }

  // 有界重试健康检查，并要求协议版本与模块版本一致
  private async probeHealth(input: {
    client: LocalLlmHttpClient;
    module: LocalLlmSupervisorModuleSource;
    signal: AbortSignal;
    attempts: number;
    timeoutMs: number;
  }): Promise<{ ok: true; value: LocalLlmHealthResponse } | { ok: false; fault: LocalLlmFault }> {
    const attempts = Math.max(1, input.attempts);
    let lastFault: LocalLlmFault | null = null;
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      if (input.signal.aborted) {
        return {
          ok: false,
          fault: createLocalLlmFault({
            code: 'engine_unavailable',
            detail: { reason: 'aborted' },
          }),
        };
      }
      const result = await input.client.health({
        signal: input.signal,
        timeoutMs: input.timeoutMs,
      });
      if (result.ok) {
        const health = result.value;
        if (
          health.protocolVersion !== LOCAL_LLM_PROTOCOL_VERSION ||
          health.moduleVersion !== input.module.manifest.moduleVersion
        ) {
          return {
            ok: false,
            fault: createLocalLlmFault({
              code: 'engine_protocol_error',
              detail: { reason: 'health_identity_mismatch' },
            }),
          };
        }
        if (health.ready) {
          return { ok: true, value: health };
        }
        lastFault = createLocalLlmFault({
          code: 'process_health_failed',
          detail: { reason: 'not_ready' },
        });
      } else {
        lastFault = result.fault;
        if (result.fault.code === 'engine_auth_failed') {
          return { ok: false, fault: result.fault };
        }
      }
      if (attempt < attempts) {
        const waited = await delayWithSignal(this.timings.healthRetryDelayMs, input.signal);
        if (!waited) {
          return {
            ok: false,
            fault: createLocalLlmFault({
              code: 'engine_unavailable',
              detail: { reason: 'aborted' },
            }),
          };
        }
      }
    }
    if (lastFault !== null && lastFault.code === 'engine_timeout') {
      return {
        ok: false,
        fault: createLocalLlmFault({
          code: 'process_health_timeout',
          detail: { reason: 'health_timeout', attempts },
        }),
      };
    }
    return {
      ok: false,
      fault: createLocalLlmFault({
        code: 'process_health_failed',
        detail: { reason: 'health_failed', attempts },
      }),
    };
  }

  // 刷新模型与实例缓存，失败时保留已有内容
  private async refreshEngineData(
    engine: LocalLlmEngineRecord,
    signal: AbortSignal,
  ): Promise<void> {
    const options: LocalLlmRequestOptions = {
      signal,
      timeoutMs: this.timings.requestTimeoutMs,
    };
    const [modelsResult, instancesResult] = await Promise.all([
      engine.client.models(options),
      engine.client.instances(options),
    ]);
    if (this.active !== engine) {
      return;
    }
    let changed = false;
    if (modelsResult.ok) {
      this.models = modelsResult.value.models;
      changed = true;
    }
    if (instancesResult.ok) {
      this.instances = instancesResult.value.instances;
      changed = true;
    }
    if (changed) {
      this.publish();
    }
  }

  // 挂接自建进程树的退出与错误监听
  private attachExitWatcher(engine: LocalLlmEngineRecord): void {
    const tree = engine.tree;
    if (tree === null) {
      return;
    }
    void tree.exited.then(
      (info) => this.handleEngineExit(engine, info),
      () => this.handleEngineExit(engine, { code: null, signal: null }),
    );
    tree.stdout?.on('error', () => {
      this.handleEngineExit(engine, { code: null, signal: null });
    });
    tree.stdout?.once('close', () => {
      this.handleEngineExit(engine, { code: null, signal: null });
    });
  }

  // 挂接被接管引擎的定时存活检查
  private attachAdoptedMonitor(engine: LocalLlmEngineRecord): void {
    if (engine.monitorTimer !== null) {
      return;
    }
    const timer = setInterval(() => {
      if (engine.stopping || this.active !== engine) {
        return;
      }
      if (!this.isProcessAlive(engine.pid)) {
        this.handleEngineExit(engine, { code: null, signal: null });
      }
    }, 500);
    timer.unref();
    engine.monitorTimer = timer;
  }

  // 引擎异常退出：状态置为不可用、清空能力与模型、释放资源且不自动重启
  private handleEngineExit(
    engine: LocalLlmEngineRecord,
    info: { code: number | null; signal: NodeJS.Signals | null },
  ): void {
    if (engine.stopping || this.active !== engine) {
      return;
    }
    this.active = null;
    this.managerState = 'unavailable';
    this.capabilities = null;
    this.models = [];
    this.instances = [];
    this.lastFault = createLocalLlmFault({
      code: 'engine_exited',
      detail: {
        pid: engine.pid,
        exit_code: info.code ?? -1,
        signal: info.signal ?? 'none',
      },
    });
    this.log('error', 'engine_exited', {
      pid: engine.pid,
      exit_code: info.code ?? -1,
    });
    this.publish();
    void this.releaseAfterExit(engine);
  }

  // 异常退出后的异步资源释放
  private async releaseAfterExit(engine: LocalLlmEngineRecord): Promise<void> {
    engine.stopping = true;
    this.clearAdoptedMonitor(engine);
    try {
      await engine.tree?.release();
    } catch {
      // 句柄已经释放
    }
    if (engine.ownsLock) {
      try {
        await this.startupLock.release(engine.lockRecord);
      } catch {
        // 锁文件清理失败不影响主流程
      }
    }
  }

  // 停止并释放激活引擎；锁只在仍属于自己时删除
  private async disposeEngine(engine: LocalLlmEngineRecord): Promise<void> {
    engine.stopping = true;
    this.clearAdoptedMonitor(engine);
    this.log('info', 'engine_stopping', { pid: engine.pid, port: engine.port });
    if (engine.tree !== null) {
      try {
        await engine.tree.terminate();
      } catch {
        this.log('warn', 'engine_terminate_failed', {
          pid: engine.pid,
          reason: 'terminate_failed',
        });
      }
      try {
        await engine.tree.release();
      } catch {
        // 句柄已经释放
      }
    } else if (engine.adopted) {
      try {
        const terminated = await this.terminateAdoptedProcessTree(engine.pid);
        if (!terminated) {
          this.log('warn', 'engine_terminate_failed', {
            pid: engine.pid,
            reason: 'still_alive',
          });
        }
      } catch {
        this.log('warn', 'engine_terminate_failed', {
          pid: engine.pid,
          reason: 'terminate_failed',
        });
      }
    }
    if (engine.ownsLock) {
      try {
        await this.startupLock.release(engine.lockRecord);
      } catch {
        this.log('warn', 'startup_lock_release_failed', { reason: 'release_failed' });
      }
    }
  }

  // 停止时释放当前激活引擎并刷新状态
  private async disposeActiveForStop(): Promise<void> {
    const engine = this.active;
    this.active = null;
    if (engine !== null) {
      await this.disposeEngine(engine);
    }
    this.capabilities = null;
    this.models = [];
    this.instances = [];
    this.managerState = this.configuredModule === null ? 'unconfigured' : 'unavailable';
    this.publish();
  }

  // 清理接管引擎的存活轮询计时器
  private clearAdoptedMonitor(engine: LocalLlmEngineRecord): void {
    if (engine.monitorTimer !== null) {
      clearInterval(engine.monitorTimer);
      engine.monitorTimer = null;
    }
  }

  // 启动失败：置为不可用并保留模块摘要供界面展示
  private failStartup(
    code: LocalLlmFaultCode,
    detail: LocalLlmDiagnosticDetail,
  ): LocalLlmSupervisorOperationResult {
    return this.failStartupFromFault(createLocalLlmFault({ code, detail }));
  }

  // 以故障对象结束启动流程
  private failStartupFromFault(fault: LocalLlmFault): LocalLlmSupervisorOperationResult {
    this.managerState = 'unavailable';
    this.capabilities = null;
    this.models = [];
    this.instances = [];
    this.lastFault = fault;
    this.publish();
    this.log('error', 'startup_failed', { fault_code: fault.code });
    return { snapshot: this.getSnapshot(), fault };
  }

  // 仅在仍是自己记录的锁时释放锁
  private async releaseLockQuietly(record: LocalLlmStartupLockRecord): Promise<void> {
    try {
      await this.startupLock.release(record);
    } catch {
      // 锁清理失败不影响启动失败的上报
    }
  }

  // 记录操作失败并返回当前快照
  private failOperation(
    code: LocalLlmFaultCode,
    detail?: LocalLlmDiagnosticDetail | null,
  ): LocalLlmSupervisorOperationResult {
    const fault = createLocalLlmFault({ code, detail: detail ?? null });
    this.lastFault = fault;
    this.log('warn', 'operation_failed', { fault_code: code });
    return { snapshot: this.getSnapshot(), fault };
  }

  // 操作因停止或取消而直接结束
  private abortedOutcome(): LocalLlmSupervisorOperationResult {
    return {
      snapshot: this.getSnapshot(),
      fault: createLocalLlmFault({ code: 'engine_unavailable', detail: { reason: 'aborted' } }),
    };
  }

  // 串行执行操作，并支持停止时取消排队与在途操作
  private enqueue(
    task: (signal: AbortSignal) => Promise<LocalLlmSupervisorOperationResult>,
  ): Promise<LocalLlmSupervisorOperationResult> {
    const controller = new AbortController();
    this.controllers.add(controller);
    if (this.stopRequested) {
      controller.abort();
    }
    const run = this.chain.then(async () => {
      try {
        if (controller.signal.aborted) {
          return this.abortedOutcome();
        }
        this.currentAbort = controller;
        try {
          return await task(controller.signal);
        } catch {
          return this.failOperation('internal_error', { reason: 'operation_exception' });
        } finally {
          if (this.currentAbort === controller) {
            this.currentAbort = null;
          }
        }
      } finally {
        this.controllers.delete(controller);
      }
    });
    this.chain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  // 生成快照对象，禁止包含故障详情与宿主机路径
  private buildSnapshot(): LocalLlmSnapshot {
    const ready = this.managerState === 'ready';
    const instanceForModel = new Map<string, LocalLlmInstanceInfo>();
    if (ready) {
      for (const instance of this.instances) {
        const current = instanceForModel.get(instance.modelId);
        if (
          current === undefined ||
          current.state === 'unloaded' ||
          current.state === 'faulted'
        ) {
          instanceForModel.set(instance.modelId, instance);
        }
      }
    }
    return {
      revision: this.revision,
      updatedAt: this.now().toISOString(),
      managerState: this.managerState,
      configured: this.configuredModule !== null,
      module: this.configuredModule === null ? null : buildModuleSummary(this.configuredModule),
      capabilities: ready ? this.capabilities : null,
      models: ready
        ? this.models.map((record) =>
            buildModelSummary(record, instanceForModel.get(record.id) ?? null),
          )
        : [],
      instances: ready ? this.instances.map(buildInstanceSnapshot) : [],
      activities: [],
      userMessage: this.managerState === 'unavailable' ? LOCAL_LLM_UNAVAILABLE_MESSAGE : null,
      canSelectModule:
        this.managerState !== 'validating' && this.managerState !== 'starting',
      canScanModels: ready,
    };
  }

  // 递增版本号并通知全部订阅者
  private publish(): void {
    this.revision += 1;
    this.cachedSnapshot = null;
    const snapshot = this.getSnapshot();
    for (const listener of [...this.listeners]) {
      try {
        listener(snapshot);
      } catch {
        // 订阅者异常不影响监督流程
      }
    }
  }

  // 写入一条安全诊断日志
  private log(
    level: LocalLlmSupervisorLogEntry['level'],
    event: string,
    detail?: LocalLlmDiagnosticDetail,
  ): void {
    try {
      this.logger({ level, event, detail: detail ?? null });
    } catch {
      // 日志接收器异常不影响监督流程
    }
  }

}
