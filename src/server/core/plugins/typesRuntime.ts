import type {
  BeforeCreatePluginRequest,
  DownloadPluginCapabilityName,
  DownloadPluginConfig,
  DownloadPluginHookError,
  DownloadPluginHookName,
  DownloadPluginLogEntry,
  DownloadPluginNotifyEvent,
  DownloadPluginTaskSnapshot,
  TerminalHookContext,
} from '../../../main/utils/downloadPlugins/types';
import type { DownloadPluginFfmpegApi } from '../../../main/utils/downloadPlugins/ffmpeg/ffmpegTypes';
import type { PluginSandbox } from '../../../main/utils/downloadPlugins/sandbox/sandboxTypes';
import type {
  HeadlessPluginManifest,
  PluginInstallRecord,
} from './typesManifest';
import type { PluginDescriptor } from './typesStore';

/** 创建任务前分发结果 */
export interface BeforeCreateDispatchResult {
  /** 合并后的请求 */
  request: BeforeCreatePluginRequest;
  /** 成功执行的插件 */
  appliedPlugins: string[];
  /** 被隔离的错误 */
  errors: DownloadPluginHookError[];
}

/** 终止态分发结果 */
export interface TerminalDispatchResult {
  /** 合并后的上下文 */
  context: TerminalHookContext;
  /** 被隔离的错误 */
  errors: DownloadPluginHookError[];
}

/** 钩子分发器 */
export interface PluginHookDispatcher {
  /** 分发创建任务前钩子 */
  dispatchBeforeCreate(
    request: BeforeCreatePluginRequest,
  ): Promise<BeforeCreateDispatchResult>;
  /** 分发完成前钩子 */
  dispatchBeforeFinalize(
    context: TerminalHookContext,
  ): Promise<TerminalDispatchResult>;
  /** 分发完成钩子（自动先执行完成前钩子） */
  dispatchAfterComplete(
    context: TerminalHookContext,
  ): Promise<TerminalDispatchResult>;
  /** 分发失败钩子 */
  dispatchOnError(
    context: TerminalHookContext,
  ): Promise<TerminalDispatchResult>;
  /** 根据任务状态变化分发终止态钩子 */
  handleTaskSnapshot(
    task: DownloadPluginTaskSnapshot,
    previousStatus?: string,
  ): Promise<TerminalDispatchResult | null>;
}

/** 命令调用方 */
export type PluginCommandCaller = 'route' | 'internal';

/** 命令执行选项 */
export interface PluginCommandOptions {
  /** 调用方 */
  caller?: PluginCommandCaller;
  /** 当前调用深度 */
  depth?: number;
}

/** 命令执行结果 */
export interface PluginCommandResult {
  /** 限定命令名 */
  name: string;
  /** 插件标识 */
  pluginId: string;
  /** 命令标识 */
  commandId: string;
  /** 命令返回值 */
  value: unknown;
  /** 执行耗时 */
  durationMs: number;
}

/** 运行时参数 */
export interface PluginRuntimeOptions {
  /** 插件注册表 */
  registry: PluginRegistry;
  /** 时间源 */
  now: () => number;
  /** 插件数据根目录 */
  dataRoot: string;
  /** 钩子超时 */
  timeoutMs: number;
  /** 沙箱内存上限 */
  memoryLimitBytes: number;
  /** 通知投递 */
  notify?: (pluginId: string, event: DownloadPluginNotifyEvent) => void;
  /** 沙箱实现 */
  sandbox?: PluginSandbox;
  /** FFmpeg 能力 */
  ffmpeg?: DownloadPluginFfmpegApi | null;
  /** 命令最大调用深度 */
  maxCommandDepth: number;
  /** 命令限流配置 */
  commandRateLimit: { maxCalls: number; windowMs: number };
}

/** 插件注册表条目 */
export interface PluginRuntimeEntry {
  /** 插件清单 */
  manifest: HeadlessPluginManifest;
  /** 安装记录 */
  record: PluginInstallRecord;
  /** 是否启用 */
  enabled: boolean;
  /** 当前配置 */
  config: DownloadPluginConfig;
  /** 键值存储 */
  storage: Record<string, string>;
  /** 最近日志 */
  logs: DownloadPluginLogEntry[];
}

/** 插件注册表 */
export interface PluginRegistry {
  /** 列出插件 */
  list(): PluginRuntimeEntry[];
  /** 判断是否存在 */
  has(pluginId: string): boolean;
  /** 读取插件 */
  get(pluginId: string): PluginRuntimeEntry | undefined;
  /** 注册插件 */
  register(entry: PluginRuntimeEntry): void;
  /** 原子替换插件 */
  replace(entry: PluginRuntimeEntry): void;
  /** 注销插件 */
  unregister(pluginId: string): void;
  /** 启用或停用插件 */
  setEnabled(pluginId: string, enabled: boolean): PluginDescriptor;
  /** 读取启用插件 */
  getEnabled(hook: DownloadPluginHookName): PluginRuntimeEntry[];
  /** 读取插件配置 */
  getConfig(pluginId: string): DownloadPluginConfig;
  /** 读取键值存储 */
  getStorage(pluginId: string): Record<string, string>;
  /** 写入键值存储 */
  setStorageItem(pluginId: string, key: string, value: string): void;
  /** 删除键值存储 */
  deleteStorageItem(pluginId: string, key: string): void;
  /** 追加日志 */
  appendLog(
    pluginId: string,
    level: DownloadPluginLogEntry['level'],
    message: string,
  ): void;
  /** 读取日志 */
  getLogs(pluginId: string, limit?: number): DownloadPluginLogEntry[];
  /** 设置加载错误 */
  setLoadError(pluginId: string, error?: string): void;
  /** 立即持久化 */
  flush(): void;
  /** 释放资源 */
  dispose(): void;
}

/** 插件运行时 */
export interface HeadlessPluginRuntime extends PluginHookDispatcher {
  /** 执行插件命令 */
  executeCommand(
    name: string,
    args: unknown,
    options?: PluginCommandOptions,
  ): Promise<PluginCommandResult>;
  /** 读取插件源码钩子能力名称 */
  getHookNames(pluginId: string): DownloadPluginHookName[];
  /** 读取插件能力名称 */
  getCapabilities(pluginId: string): DownloadPluginCapabilityName[];
  /** 释放资源 */
  dispose(): void;
}
