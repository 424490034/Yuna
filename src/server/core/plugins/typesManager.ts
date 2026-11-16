import type { DownloadPluginNotifyEvent } from '../../../main/utils/downloadPlugins/types';
import type { DownloadPluginFfmpegApi } from '../../../main/utils/downloadPlugins/ffmpeg/ffmpegTypes';
import type { PluginSandbox } from '../../../main/utils/downloadPlugins/sandbox/sandboxTypes';
import type { TrustedPluginKey } from '../../../main/utils/downloadPlugins/external/trustKeys';
import type {
  PluginInstallOptions,
  PluginInstallResult,
} from './typesManifest';
import type {
  PluginDescriptor,
  PluginDiagnostics,
  PluginPaths,
  PluginStore,
  TrustRootStatus,
} from './typesStore';
import type { HeadlessPluginRuntime } from './typesRuntime';

/** 插件管理器 */
export interface HeadlessPluginManager extends HeadlessPluginRuntime {
  /** 列出插件 */
  list(): PluginDescriptor[];
  /** 读取插件摘要 */
  get(pluginId: string): PluginDescriptor | undefined;
  /** 安装插件 */
  install(
    sourcePath: string,
    options?: PluginInstallOptions,
  ): Promise<PluginInstallResult>;
  /** 更新插件 */
  update(
    pluginId: string,
    sourcePath: string,
    options?: PluginInstallOptions,
  ): Promise<PluginInstallResult>;
  /** 卸载插件 */
  uninstall(pluginId: string): Promise<void>;
  /** 启用或停用插件 */
  setEnabled(pluginId: string, enabled: boolean): PluginDescriptor;
  /** 读取诊断快照 */
  getDiagnostics(): PluginDiagnostics;
  /** 读取插件路径 */
  getPaths(): PluginPaths;
  /** 读取信任根状态 */
  getTrustRoot(): TrustRootStatus;
  /** 立即持久化 */
  flush(): void;
}

/** 插件管理器参数 */
export interface HeadlessPluginManagerOptions {
  /** 插件根目录 */
  baseDir?: string;
  /** 状态存储 */
  store?: PluginStore;
  /** 时间源 */
  now?: () => number;
  /** 通知投递 */
  notify?: (pluginId: string, event: DownloadPluginNotifyEvent) => void;
  /** 是否允许未签名插件 */
  allowUnsigned?: boolean;
  /** 注入可信公钥 */
  trustedKeys?: TrustedPluginKey[];
  /** 注入内置信任锚 */
  trustAnchor?: unknown;
  /** 宿主版本 */
  hostVersion?: string;
  /** 钩子超时 */
  timeoutMs?: number;
  /** 沙箱内存上限 */
  memoryLimitBytes?: number;
  /** 沙箱实现 */
  sandbox?: PluginSandbox;
  /** FFmpeg 能力 */
  ffmpeg?: DownloadPluginFfmpegApi | null;
  /** 命令最大调用深度 */
  maxCommandDepth?: number;
  /** 命令限流配置 */
  commandRateLimit?: { maxCalls: number; windowMs: number };
}

/** 插件错误码 */
export type PluginErrorCode =
  | 'PLUGIN_INVALID_MANIFEST'
  | 'PLUGIN_ENGINE_UNSUPPORTED'
  | 'PLUGIN_ENGINE_INCOMPATIBLE'
  | 'PLUGIN_SIGNATURE_MISSING'
  | 'PLUGIN_SIGNATURE_UNTRUSTED'
  | 'PLUGIN_SIGNATURE_INVALID'
  | 'PLUGIN_TRUST_ROOT_INVALID'
  | 'PLUGIN_ALREADY_INSTALLED'
  | 'PLUGIN_NOT_FOUND'
  | 'PLUGIN_NOT_INSTALLED'
  | 'PLUGIN_VERSION_CONFLICT'
  | 'PLUGIN_CONSENT_REQUIRED'
  | 'PLUGIN_DISABLED'
  | 'PLUGIN_COMMAND_NOT_FOUND'
  | 'PLUGIN_COMMAND_NOT_PUBLIC'
  | 'PLUGIN_COMMAND_RATE_LIMITED'
  | 'PLUGIN_COMMAND_DEPTH_EXCEEDED'
  | 'PLUGIN_COMMAND_INVALID_ARGUMENTS'
  | 'PLUGIN_COMMAND_INVALID_RESULT'
  | 'PLUGIN_COMMAND_FAILED'
  | 'PLUGIN_TIMEOUT'
  | 'PLUGIN_EXECUTION_FAILED'
  | 'PLUGIN_CAPABILITY_UNAVAILABLE'
  | 'PLUGIN_STORE_FAILED';
