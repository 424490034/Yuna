/**
 * 本地 LLM 主进程编排服务。
 *
 * 组合配置存储、模块解析、进程监督、诊断日志与供应商适配器，并向渲染层广播最新快照。
 * 任何启动失败都只体现在快照与诊断日志中，不阻断宿主应用启动。
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  LOCAL_LLM_IPC_CHANNELS,
  LOCAL_LLM_FAULT_CODES,
  createLocalLlmFault,
  type LocalLlmFault,
  type LocalLlmDistributionListing,
  type LocalLlmEstimateResponse,
  type LocalLlmInstallableModule,
  type LocalLlmLoadRequest,
  type LocalLlmLoadPreset,
  type LocalLlmAllModeDefaults,
  type LocalLlmAppMode,
  type LocalLlmModeDefaults,
  type LocalLlmLogTailResponse,
  type LocalLlmModuleSelection,
  type LocalLlmResult,
  type LocalLlmScanRequest,
  type LocalLlmSnapshot,
  type LocalLlmUnloadInstanceRequest,
  type ResolvedLocalLlmModule,
} from '../../../shared/localLlm/contracts';
import { validateLocalLlmSnapshot } from '../../../shared/localLlm/validation';
import { LocalLlmConfigStore } from './LocalLlmConfigStore';
import { LocalLlmDiagnostics } from './LocalLlmDiagnostics';
import { LocalLlmModelWatcher } from './LocalLlmModelWatcher';
import { readLatestLocalLlmLogTail } from './LocalLlmLogTail';
import {
  readModelBuildConfig,
  readLlamaBuildConfig,
  resolveLlamaServer,
  writeModelBuildConfig,
  writeLlamaBuildConfig,
} from './LocalLlmBuildConfig';
import {
  readModeDefaultsConfig,
  writeModeDefaultsConfig,
} from './LocalLlmModeConfig';
import { LocalLlmModuleInstaller } from './LocalLlmModuleInstaller';
import type {
  LocalLlmInstalledModule,
  LocalLlmModuleDistribution,
} from './LocalLlmModuleDistribution';
import { resolveLocalLlmModule } from './LocalLlmModuleResolver';
import type { LocalLlmTrustedPublicKeys } from './moduleSignature';
import {
  LocalLlmProviderAdapter,
  type LocalLlmProviderSupervisorPort,
} from './LocalLlmProviderAdapter';
import {
  clearActiveLocalLlmProviderAdapter,
  setActiveLocalLlmProviderAdapter,
} from './LocalLlmProviderAdapterRegistry';
import {
  LocalLlmSupervisor,
  type LocalLlmSupervisorOperationResult,
  type LocalLlmSupervisorOptions,
} from './LocalLlmSupervisor';

// 服务依赖的监督器端口
export interface LocalLlmServiceSupervisor extends LocalLlmProviderSupervisorPort {
  // 首次启动或切换模块
  start(module: ResolvedLocalLlmModule): Promise<LocalLlmSupervisorOperationResult>;
  // 切换模块
  switchModule(module: ResolvedLocalLlmModule): Promise<LocalLlmSupervisorOperationResult>;
  // 清除模块并停止引擎
  reset(): Promise<LocalLlmSupervisorOperationResult>;
  // 停止引擎
  stop(): Promise<void>;
  // 重新扫描模型目录
  scanModels(request?: LocalLlmScanRequest): Promise<LocalLlmSupervisorOperationResult>;
  // 加载模型实例
  loadInstance(request: LocalLlmLoadRequest): Promise<LocalLlmSupervisorOperationResult>;
  // 按加载预设估算显存/内存占用
  estimateMemory?: (request: LocalLlmLoadRequest) => Promise<LocalLlmResult<LocalLlmEstimateResponse>>;
  // 卸载模型实例
  unloadInstance(input: { instanceId: string; force?: boolean }): Promise<LocalLlmSupervisorOperationResult>;
  // 刷新实例状态
  refreshInstances(): Promise<LocalLlmSupervisorOperationResult>;
  // 读取最近一次故障
  getLastFault(): LocalLlmFault | null;
  // 设置自定义 llama-server 路径（下次启动引擎时生效）
  setLlamaServerPath?: (path: string | null) => void;
}

// 服务构造依赖，全部可注入便于测试
export interface LocalLlmServiceDeps {
  // 配置存储
  configStore: LocalLlmConfigStore;
  // 诊断日志
  diagnostics: LocalLlmDiagnostics;
  // 进程监督器
  supervisor: LocalLlmServiceSupervisor;
  // 供应商适配器
  adapter: LocalLlmProviderAdapter;
  // 模块解析实现
  resolveModule: (
    selection: LocalLlmModuleSelection,
  ) => Promise<LocalLlmResult<ResolvedLocalLlmModule>>;
  // 可选的模块安装器，仅主进程内部使用
  installer?: LocalLlmModuleInstaller | null;
}

// 渲染层订阅目标的最小结构
export interface LocalLlmSubscriberTarget {
  // webContents 唯一 ID
  readonly id: number;
  // 向渲染层推送快照
  send(channel: string, ...args: unknown[]): void;
  // 是否已经销毁
  isDestroyed(): boolean;
  // 监听窗口销毁事件
  once(event: 'destroyed', listener: () => void): unknown;
}

// 创建默认服务时的可注入选项
export interface CreateLocalLlmServiceOptions {
  // 用户数据目录
  userDataDir: string;
  // 受信任签名公钥表
  trustedPublicKeys?: LocalLlmTrustedPublicKeys;
  // 时钟
  now?: () => Date;
  // 可选的模块安装器
  installer?: LocalLlmModuleInstaller | null;
  // 可选的模块解析实现
  resolveModule?: LocalLlmServiceDeps['resolveModule'];
  // 可选的监督器构造参数
  supervisorOptions?: Omit<Partial<LocalLlmSupervisorOptions>, 'userDataDir'>;
  // 主进程受信配置提供的模块分发清单
  distribution?: LocalLlmModuleDistribution;
  // 模块安装根目录；提供分发清单时缺省为 <userDataDir>/local-llm/modules
  installRoot?: string;
}

// 本地 LLM 主进程服务
export class LocalLlmService {
  // 配置存储
  private readonly configStore: LocalLlmConfigStore;
  // 诊断日志
  private readonly diagnostics: LocalLlmDiagnostics;
  // 监督器
  private readonly supervisor: LocalLlmServiceSupervisor;
  // 供应商适配器
  private readonly adapter: LocalLlmProviderAdapter;
  // 模块解析实现
  private readonly resolveModule: LocalLlmServiceDeps['resolveModule'];
  // 可选的模块安装器
  private readonly installer: LocalLlmModuleInstaller | null;
  // 渲染层订阅者
  private readonly subscribers = new Map<number, LocalLlmSubscriberTarget>();
  // 监督器退订函数
  private readonly unsubscribeSupervisor: () => void;
  // 实例处于过渡态时的刷新定时器
  private instanceRefreshTimer: ReturnType<typeof setTimeout> | null = null;
  // 模型目录监听器
  private modelWatcher: LocalLlmModelWatcher | null = null;
  // 操作串行队列尾部
  private mutationChain: Promise<void> = Promise.resolve();
  // 初始化承诺，保证只执行一次
  private initializePromise: Promise<void> | null = null;
  // 最近一次启动成功的已解析模块，供失败回滚配置
  private lastResolvedModule: ResolvedLocalLlmModule | null = null;
  // 自定义 llama.cpp 构建目录；null 表示使用模块随附构建
  private llamaBuildDir: string | null = null;
  // 当前引擎实际应用的构建目录
  private appliedLlamaBuildDir: string | null = null;
  // 模型级固定构建目录映射
  private modelBuildDirs: Record<string, string> = {};
  // 按模型、按模式的覆盖设置
  private modeDefaults: LocalLlmAllModeDefaults = {};
  // 每个模型最近一次成功加载使用的预设
  private loadedPresets = new Map<string, LocalLlmLoadPreset>();
  // 是否已释放
  private disposed = false;

  constructor(deps: LocalLlmServiceDeps) {
    this.configStore = deps.configStore;
    this.diagnostics = deps.diagnostics;
    this.supervisor = deps.supervisor;
    this.adapter = deps.adapter;
    this.resolveModule = deps.resolveModule;
    this.installer = deps.installer ?? null;
    setActiveLocalLlmProviderAdapter(this.adapter);
    this.unsubscribeSupervisor = this.supervisor.subscribe((snapshot) => {
      this.broadcast(snapshot);
      this.ensureInstanceRefresh(snapshot);
    });
  }

  // 初始化：读取配置并尝试按最后有效模块启动；任何失败都不会抛出
  initialize(): Promise<void> {
    if (this.initializePromise) {
      return this.initializePromise;
    }
    this.initializePromise = this.runInitialize();
    return this.initializePromise;
  }

  // 读取最新快照
  getSnapshot(): LocalLlmSnapshot {
    return this.supervisor.getSnapshot();
  }

  // 读取供应商适配器
  getProviderAdapter(): LocalLlmProviderAdapter {
    return this.adapter;
  }

  // 读取监督器
  getSupervisor(): LocalLlmServiceSupervisor {
    return this.supervisor;
  }

  // 读取模块安装器；未装配时为 null
  getInstaller(): LocalLlmModuleInstaller | null {
    return this.installer;
  }

  /** 读取当前宿主平台与架构可安装的受信分发版本 */
  getDistributionListing(): LocalLlmDistributionListing {
    const entries = this.installer?.getDistributionEntries() ?? [];
    const modules: LocalLlmInstallableModule[] = [];
    const seen = new Set<string>();
    for (const entry of entries) {
      if (entry.platform !== process.platform || entry.arch !== process.arch) {
        continue;
      }
      const key = `${entry.moduleId}@${entry.moduleVersion}`;
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      modules.push({ moduleId: entry.moduleId, moduleVersion: entry.moduleVersion });
    }
    return { modules };
  }

  /** 安装并激活受信分发清单中指定的模块版本 */
  async installDistributionModule(input: {
    moduleId: string;
    moduleVersion: string;
  }): Promise<LocalLlmResult<LocalLlmInstalledModule>> {
    if (!this.installer) {
      return {
        ok: false,
        fault: createLocalLlmFault({
          code: LOCAL_LLM_FAULT_CODES.configInvalid,
          detail: { field: 'distribution', reason: 'distribution_unavailable' },
        }),
      };
    }
    return this.installer.install({
      moduleId: input.moduleId,
      moduleVersion: input.moduleVersion,
    });
  }

  // 读取受信配置路径，供诊断使用
  getConfigFilePath(): string {
    return this.configStore.filePath;
  }

  // 登记一个渲染层订阅者；同一 webContents 只保留一次
  subscribeSubscriber(target: LocalLlmSubscriberTarget): void {
    if (this.disposed) {
      return;
    }
    if (this.subscribers.has(target.id)) {
      return;
    }
    this.subscribers.set(target.id, target);
    try {
      target.once('destroyed', () => {
        if (this.subscribers.get(target.id) === target) {
          this.subscribers.delete(target.id);
        }
      });
    } catch {
      // 订阅目标不支持销毁事件时由推送时的 isDestroyed 兜底清理
    }
  }

  // 移除指定渲染层订阅者
  unsubscribeSubscriber(id: number): void {
    this.subscribers.delete(id);
  }

  // 返回当前订阅者数量
  getSubscriberCount(): number {
    return this.subscribers.size;
  }

  // 保存用户选择的模块并切换引擎；失败时保留原模块与原配置
  selectModule(selection: LocalLlmModuleSelection): Promise<LocalLlmSupervisorOperationResult> {
    return this.enqueueMutation(async () => {
      let resolved: LocalLlmResult<ResolvedLocalLlmModule>;
      try {
        resolved = await this.resolveModule(selection);
      } catch {
        return this.failWithCurrent(
          createLocalLlmFault({ code: LOCAL_LLM_FAULT_CODES.internalError, detail: { stage: 'resolve' } }),
        );
      }
      if (!resolved.ok) {
        return this.failWithCurrent(resolved.fault);
      }
      const saved = await this.configStore.saveActiveModule({ resolved: resolved.value });
      if (!saved.ok) {
        return this.failWithCurrent(saved.fault);
      }
      let result: LocalLlmSupervisorOperationResult;
      try {
        result = await this.supervisor.start(resolved.value);
      } catch {
        result = {
          snapshot: this.supervisor.getSnapshot(),
          fault: createLocalLlmFault({
            code: LOCAL_LLM_FAULT_CODES.internalError,
            detail: { stage: 'start' },
          }),
        };
      }
      if (result.fault) {
        await this.restoreConfigQuietly();
        return this.failWithCurrent(result.fault);
      }
      this.lastResolvedModule = resolved.value;
      this.restartModelWatcher(resolved.value);
      return result;
    });
  }

  // 清除模块配置并停止引擎
  clearModule(): Promise<LocalLlmSupervisorOperationResult> {
    return this.enqueueMutation(async () => {
      const cleared = await this.configStore.clearActiveModule();
      if (!cleared.ok) {
        return this.failWithCurrent(cleared.fault);
      }
      this.lastResolvedModule = null;
      this.stopModelWatcher();
      try {
        const result = await this.supervisor.reset();
        this.loadedPresets.clear();
        if (result.fault) {
          await this.recordFault(result.fault);
        }
        return result;
      } catch {
        return this.failWithCurrent(
          createLocalLlmFault({ code: LOCAL_LLM_FAULT_CODES.internalError, detail: { stage: 'reset' } }),
        );
      }
    });
  }

  // 重新扫描模型目录
  scanModels(request: LocalLlmScanRequest = {}): Promise<LocalLlmSupervisorOperationResult> {
    return this.invokeSupervisor(() => this.supervisor.scanModels(request));
  }

  // 加载模型实例
  async loadInstance(request: LocalLlmLoadRequest): Promise<LocalLlmSupervisorOperationResult> {
    if (!(await this.applyModelBuild(request.modelId))) {
      return this.failWithCurrent(
        createLocalLlmFault({
          code: LOCAL_LLM_FAULT_CODES.engineUnavailable,
          detail: { reason: 'llama_build_unavailable' },
        }),
      );
    }
    let result = await this.invokeSupervisor(() => this.supervisor.loadInstance(request));
    if (!result.fault || result.fault.code !== 'model_insufficient_memory') {
      if (!result.fault) this.loadedPresets.set(request.modelId, request.preset);
      return result;
    }
    // 显存不足时按最近最少使用顺序卸载空闲实例后重试
    const candidates = this.supervisor
      .getSnapshot()
      .instances.filter(
        (instance) =>
          instance.modelId !== request.modelId &&
          instance.activeRequests === 0 &&
          instance.canUnload &&
          (instance.state === 'ready' || instance.state === 'idle'),
      )
      .sort((left, right) => {
        const leftTime = left.lastUsedAt ? Date.parse(left.lastUsedAt) : 0;
        const rightTime = right.lastUsedAt ? Date.parse(right.lastUsedAt) : 0;
        return leftTime - rightTime;
      });
    for (const instance of candidates) {
      await this.invokeSupervisor(() =>
        this.supervisor.unloadInstance({ instanceId: instance.id, force: false }),
      );
      result = await this.invokeSupervisor(() => this.supervisor.loadInstance(request));
      if (!result.fault || result.fault.code !== 'model_insufficient_memory') {
        if (!result.fault) this.loadedPresets.set(request.modelId, request.preset);
        return result;
      }
    }
    return result;
  }

  // 按加载预设估算显存/内存占用，不创建实例
  async estimateMemory(
    request: LocalLlmLoadRequest,
  ): Promise<LocalLlmResult<LocalLlmEstimateResponse>> {
    if (!this.supervisor.estimateMemory) {
      return {
        ok: false,
        fault: createLocalLlmFault({
          code: LOCAL_LLM_FAULT_CODES.engineUnavailable,
          detail: { reason: 'estimate_unavailable' },
        }),
      };
    }
    return this.supervisor.estimateMemory(request);
  }

  // 返回当前模块的模型目录绝对路径；未配置模块时为 null
  getModelsDirectory(): string | null {
    const module = this.lastResolvedModule;
    if (!module) {
      return null;
    }
    return path.join(
      module.moduleRoot,
      ...module.manifest.dataLayout.modelsDir.split(/[\\/]+/).filter(Boolean),
    );
  }

  // 解析已扫描模型的主权重绝对路径；模型或路径无效时返回 null
  getModelSourcePath(modelId: string): string | null {
    const modelsDir = this.getModelsDirectory();
    const summary = this.supervisor.getSnapshot().models.find((model) => model.id === modelId);
    const relative = summary?.resources.primaryFile;
    if (!modelsDir || !relative) {
      return null;
    }
    const root = path.resolve(modelsDir);
    const target = path.resolve(root, ...relative.split(/[\\/]+/).filter(Boolean));
    return target.startsWith(`${root}${path.sep}`) ? target : null;
  }

  // 读取当前自定义 llama.cpp 构建目录
  getLlamaBuildDirectory(): string | null {
    return this.llamaBuildDir;
  }

  // 设置或清除自定义 llama.cpp 构建目录；下次引擎启动生效
  async setLlamaBuildDirectory(
    directory: string | null,
  ): Promise<{ directory: string | null; restartRequired: boolean }> {
    const configDir = path.dirname(this.configStore.filePath);
    if (directory === null) {
      await writeLlamaBuildConfig(configDir, null);
      this.llamaBuildDir = null;
      this.appliedLlamaBuildDir = null;
      this.supervisor.setLlamaServerPath?.(null);
      return {
        directory: null,
        restartRequired: !(await this.restartEngineForBuildChange()),
      };
    }
    const trimmed = directory.trim();
    const server = trimmed ? resolveLlamaServer(trimmed) : null;
    if (!trimmed || !server) {
      throw new Error('llama_server_not_found');
    }
    await writeLlamaBuildConfig(configDir, { directory: trimmed });
    this.llamaBuildDir = trimmed;
    this.appliedLlamaBuildDir = trimmed;
    this.supervisor.setLlamaServerPath?.(server);
    return {
      directory: trimmed,
      restartRequired: !(await this.restartEngineForBuildChange()),
    };
  }

  // 读取模型级固定构建目录
  getModelBuildDirectory(modelId: string): string | null {
    return this.modelBuildDirs[modelId] ?? null;
  }

  // 读取全部模型的按模式覆盖设置
  getModeDefaults(): LocalLlmAllModeDefaults {
    return JSON.parse(JSON.stringify(this.modeDefaults)) as LocalLlmAllModeDefaults;
  }

  // 设置或清除某模型某模式的覆盖设置；defaults 为 null 时删除该模式条目
  async setModeDefaults(
    modelId: string,
    mode: LocalLlmAppMode,
    defaults: LocalLlmModeDefaults | null,
  ): Promise<LocalLlmModeDefaults | null> {
    const configDir = path.dirname(this.configStore.filePath);
    const next: LocalLlmAllModeDefaults = JSON.parse(
      JSON.stringify(this.modeDefaults),
    ) as LocalLlmAllModeDefaults;
    const modes = { ...(next[modelId] ?? {}) };
    if (defaults === null) {
      delete modes[mode];
    } else {
      modes[mode] = defaults;
    }
    if (Object.keys(modes).length > 0) {
      next[modelId] = modes;
    } else {
      delete next[modelId];
    }
    await writeModeDefaultsConfig(configDir, next);
    this.modeDefaults = next;
    return defaults;
  }

  // 设置或清除模型级固定构建目录；下次加载该模型时生效
  async setModelBuildDirectory(
    modelId: string,
    directory: string | null,
  ): Promise<{ modelId: string; directory: string | null }> {
    const configDir = path.dirname(this.configStore.filePath);
    if (directory === null) {
      delete this.modelBuildDirs[modelId];
      await writeModelBuildConfig(configDir, this.modelBuildDirs);
      return { modelId, directory: null };
    }
    const trimmed = directory.trim();
    if (!trimmed || !resolveLlamaServer(trimmed)) {
      throw new Error('llama_server_not_found');
    }
    this.modelBuildDirs = { ...this.modelBuildDirs, [modelId]: trimmed };
    await writeModelBuildConfig(configDir, this.modelBuildDirs);
    return { modelId, directory: trimmed };
  }

  // 加载指定模型前把引擎切换到其固定构建（无固定构建时回到全局默认构建）
  private async applyModelBuild(modelId: string): Promise<boolean> {
    const desired = this.modelBuildDirs[modelId] ?? this.llamaBuildDir;
    if (desired === this.appliedLlamaBuildDir) {
      return true;
    }
    let server: string | null = null;
    if (desired !== null) {
      server = resolveLlamaServer(desired);
      if (!server) {
        return false;
      }
    }
    this.appliedLlamaBuildDir = desired;
    this.supervisor.setLlamaServerPath?.(server);
    return this.restartEngineForBuildChange();
  }

  // llama.cpp 构建变更后重启当前模块引擎；没有活动模块时视为无需重启
  private async restartEngineForBuildChange(): Promise<boolean> {
    const module = this.lastResolvedModule;
    if (!module) {
      return true;
    }
    return this.enqueueMutation(async () => {
      try {
        await this.supervisor.stop();
        this.loadedPresets.clear();
        const result = await this.supervisor.start(module);
        if (result.fault) {
          await this.recordFault(result.fault);
          return false;
        }
        return true;
      } catch {
        return false;
      }
    });
  }

  // 在当前模块常见位置查找 llama.cpp 工具（如 llama-quantize）
  getLlamaToolPath(toolName: string): string | null {
    const module = this.lastResolvedModule;
    if (!module) {
      return null;
    }
    const executable =
      process.platform === 'win32' && !toolName.includes('.') ? `${toolName}.exe` : toolName;
    const candidates = [
      ...(this.llamaBuildDir
        ? [
            path.join(this.llamaBuildDir, executable),
            path.join(this.llamaBuildDir, 'bin', executable),
          ]
        : []),
      path.join(module.moduleRoot, 'runtime', 'llama.cpp', executable),
      path.join(module.moduleRoot, 'runtime', 'llama.cpp', 'bin', executable),
      path.join(module.moduleRoot, 'runtime', executable),
      path.join(module.moduleRoot, 'bin', executable),
    ];
    return candidates.find((candidate) => fs.existsSync(candidate)) ?? null;
  }

  // 读取最近修改的模块日志尾部；没有日志时返回空列表
  async getLogTail(maxLines = 200): Promise<LocalLlmLogTailResponse> {
    const module = this.lastResolvedModule;
    if (!module) {
      return { file: null, lines: [] };
    }
    const logsDir = path.join(
      module.moduleRoot,
      ...module.manifest.dataLayout.logsDir.split(/[\\/]+/).filter(Boolean),
    );
    const tail = await readLatestLocalLlmLogTail(logsDir, maxLines);
    return tail ?? { file: null, lines: [] };
  }

  // 从引擎重新拉取实例状态
  refreshInstances(): Promise<LocalLlmSupervisorOperationResult> {
    return this.invokeSupervisor(() => this.supervisor.refreshInstances());
  }

  // 卸载模型实例
  async unloadInstance(
    input: LocalLlmUnloadInstanceRequest,
  ): Promise<LocalLlmSupervisorOperationResult> {
    const result = await this.invokeSupervisor(() =>
      this.supervisor.unloadInstance({
        instanceId: input.instanceId,
        ...(input.force !== undefined ? { force: input.force } : {}),
      }),
    );
    if (!result.fault) {
      const remaining = new Set(result.snapshot.instances.map((instance) => instance.modelId));
      for (const modelId of [...this.loadedPresets.keys()]) {
        if (!remaining.has(modelId)) this.loadedPresets.delete(modelId);
      }
    }
    return result;
  }

  // 读取某个模型最近一次成功加载使用的预设
  getLoadedPreset(modelId: string): LocalLlmLoadPreset | null {
    return this.loadedPresets.get(modelId) ?? null;
  }

  // 释放服务：退订、取消适配器等待并停止引擎；任何失败都不抛出
  async shutdown(): Promise<void> {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.clearInstanceRefreshTimer();
    this.stopModelWatcher();
    try {
      this.unsubscribeSupervisor();
    } catch {
      // 退订失败继续停止流程
    }
    this.subscribers.clear();
    this.adapter.dispose();
    clearActiveLocalLlmProviderAdapter(this.adapter);
    try {
      await this.supervisor.stop();
    } catch {
      // 停止失败不影响宿主退出
    }
  }

  // 执行初始化流程
  private async runInitialize(): Promise<void> {
    try {
      const configDir = path.dirname(this.configStore.filePath);
      this.modelBuildDirs = await readModelBuildConfig(configDir);
      this.modeDefaults = await readModeDefaultsConfig(configDir);
      const buildConfig = await readLlamaBuildConfig(configDir);
      if (buildConfig) {
        const server = resolveLlamaServer(buildConfig.directory);
        if (server) {
          this.llamaBuildDir = buildConfig.directory;
          this.appliedLlamaBuildDir = buildConfig.directory;
          this.supervisor.setLlamaServerPath?.(server);
        }
      }
      const config = await this.configStore.load();
      if (!config.activeModule) {
        return;
      }
      const resolved = await this.resolveModule(config.activeModule.selection);
      if (!resolved.ok) {
        await this.recordFault(resolved.fault);
        return;
      }
      const result = await this.supervisor.start(resolved.value);
      if (result.fault) {
        await this.recordFault(result.fault);
        return;
      }
      this.lastResolvedModule = resolved.value;
      this.restartModelWatcher(resolved.value);
    } catch {
      await this.recordFault(
        createLocalLlmFault({ code: LOCAL_LLM_FAULT_CODES.internalError, detail: { stage: 'initialize' } }),
      );
    }
  }

  // 串行执行会同时修改配置与监督器状态的操作
  private enqueueMutation<T>(task: () => Promise<T>): Promise<T> {
    const run = this.mutationChain.then(task, task);
    this.mutationChain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  // 判断快照中是否存在需要继续轮询的过渡态实例
  private hasTransientInstance(snapshot: LocalLlmSnapshot): boolean {
    return snapshot.instances.some(
      (instance) =>
        instance.state === 'queued' ||
        instance.state === 'loading' ||
        instance.state === 'unloading',
    );
  }

  // 实例处于过渡态时安排一次状态刷新，避免管理页停留在排队状态
  private ensureInstanceRefresh(snapshot: LocalLlmSnapshot): void {
    if (this.disposed || this.instanceRefreshTimer !== null) {
      return;
    }
    if (snapshot.managerState !== 'ready' || !this.hasTransientInstance(snapshot)) {
      return;
    }
    this.instanceRefreshTimer = setTimeout(() => {
      this.instanceRefreshTimer = null;
      void this.runInstanceRefresh();
    }, 500);
  }

  // 拉取一次实例状态；仍有过渡态实例时继续安排下一次刷新
  private async runInstanceRefresh(): Promise<void> {
    if (this.disposed) {
      return;
    }
    const result = await this.invokeSupervisor(() => this.supervisor.refreshInstances());
    if (!result.fault) {
      this.ensureInstanceRefresh(this.supervisor.getSnapshot());
    }
  }

  // 清理实例状态刷新定时器
  private clearInstanceRefreshTimer(): void {
    if (this.instanceRefreshTimer !== null) {
      clearTimeout(this.instanceRefreshTimer);
      this.instanceRefreshTimer = null;
    }
  }

  // 停止模型目录监听
  private stopModelWatcher(): void {
    this.modelWatcher?.stop();
    this.modelWatcher = null;
  }

  // 按当前模块重建模型目录监听；监听失败时保持手动扫描可用
  private restartModelWatcher(module: ResolvedLocalLlmModule): void {
    this.stopModelWatcher();
    const modelsDir = path.join(
      module.moduleRoot,
      ...module.manifest.dataLayout.modelsDir.split(/[\\/]+/).filter(Boolean),
    );
    const watcher = new LocalLlmModelWatcher({
      dir: modelsDir,
      onChange: () => {
        void this.scanModels({ force: true }).catch(() => undefined);
      },
    });
    if (watcher.start()) {
      this.modelWatcher = watcher;
    }
  }

  // 执行监督器管理操作并统一记录故障
  private invokeSupervisor(
    task: () => Promise<LocalLlmSupervisorOperationResult>,
  ): Promise<LocalLlmSupervisorOperationResult> {
    return this.enqueueMutation(async () => {
      try {
        const result = await task();
        if (result.fault) {
          await this.recordFault(result.fault);
        }
        return result;
      } catch {
        return this.failWithCurrent(
          createLocalLlmFault({ code: LOCAL_LLM_FAULT_CODES.internalError, detail: { stage: 'operation' } }),
        );
      }
    });
  }

  // 记录故障并返回当前快照与故障
  private async failWithCurrent(fault: LocalLlmFault): Promise<LocalLlmSupervisorOperationResult> {
    await this.recordFault(fault);
    return { snapshot: this.supervisor.getSnapshot(), fault };
  }

  // 写入诊断日志；失败不影响业务结果
  private async recordFault(fault: LocalLlmFault): Promise<void> {
    try {
      await this.diagnostics.recordFault(fault);
    } catch {
      // 诊断写入失败不得影响主流程
    }
  }

  // 启动失败时恢复上一次成功配置；没有历史配置时清空
  private async restoreConfigQuietly(): Promise<void> {
    try {
      if (this.lastResolvedModule) {
        await this.configStore.saveActiveModule({ resolved: this.lastResolvedModule });
        return;
      }
      await this.configStore.clearActiveModule();
    } catch {
      // 回滚失败不影响已经保留的旧引擎
    }
  }

  // 向全部存活订阅者推送通过契约校验的快照
  private broadcast(snapshot: LocalLlmSnapshot): void {
    const parsed = validateLocalLlmSnapshot(snapshot);
    if (!parsed.ok) {
      return;
    }
    for (const [id, target] of [...this.subscribers]) {
      try {
        if (target.isDestroyed()) {
          this.subscribers.delete(id);
          continue;
        }
        target.send(LOCAL_LLM_IPC_CHANNELS.snapshotChanged, parsed.value);
      } catch {
        this.subscribers.delete(id);
      }
    }
  }
}

// 创建默认依赖的本地 LLM 服务
export function createLocalLlmService(options: CreateLocalLlmServiceOptions): LocalLlmService {
  const now = options.now ?? (() => new Date());
  const trustedPublicKeys = options.trustedPublicKeys ?? {};
  const resolveModule: LocalLlmServiceDeps['resolveModule'] =
    options.resolveModule ??
    ((selection) =>
      resolveLocalLlmModule({
        selection,
        trustedPublicKeys,
      }));
  const configStore = new LocalLlmConfigStore({
    filePath: path.join(options.userDataDir, 'local-llm', 'config.json'),
    now,
    validateActiveModule: async (resolved) => {
      const verdict = await resolveModule(resolved.selection);
      return verdict.ok ? { ok: true, value: null } : verdict;
    },
  });
  const diagnostics = new LocalLlmDiagnostics({
    logDir: path.join(options.userDataDir, 'logs', 'local-llm'),
    now,
  });
  const supervisor = new LocalLlmSupervisor({
    ...(options.supervisorOptions ?? {}),
    userDataDir: options.userDataDir,
  });
  const adapter = new LocalLlmProviderAdapter({ supervisor });
  // 服务实例引用，供安装器激活回调使用
  const serviceRef: { current: LocalLlmService | null } = { current: null };
  const installer =
    options.installer ??
    (options.distribution
      ? new LocalLlmModuleInstaller({
          distribution: options.distribution,
          installRoot:
            options.installRoot ?? path.join(options.userDataDir, 'local-llm', 'modules'),
          resolveModule: async (selection) => resolveModule(selection),
          activateModule: async (activation) => {
            const current = serviceRef.current;
            if (!current) {
              return {
                ok: false,
                fault: createLocalLlmFault({
                  code: LOCAL_LLM_FAULT_CODES.internalError,
                  detail: { stage: 'activate' },
                }),
              };
            }
            const result = await current.selectModule(activation.selection);
            return result.fault
              ? { ok: false, fault: result.fault }
              : { ok: true, value: undefined };
          },
        })
      : null);
  const service = new LocalLlmService({
    configStore,
    diagnostics,
    supervisor,
    adapter,
    resolveModule,
    installer,
  });
  serviceRef.current = service;
  return service;
}
