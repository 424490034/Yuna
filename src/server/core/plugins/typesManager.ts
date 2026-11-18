import type { DownloadPluginNotifyEvent } from '../../../main/utils/downloadPlugins/types';
import type { DownloadPluginFfmpegApi } from '../../../main/utils/downloadPlugins/ffmpeg/ffmpegTypes';
import type { PluginSandbox } from '../../../main/utils/downloadPlugins/sandbox/sandboxTypes';
import type { TrustedPluginKey } from '../../../main/utils/downloadPlugins/external/trustKeys';
import type { ResolveHost } from '../../../main/utils/downloadPlugins/marketplaceRemote/urlGuard';
import type {
  PluginInstallOptions,
  PluginInstallResult,
} from './typesManifest';
import type { PluginInstallSource } from './typesSource';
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
  /** 按来源安装插件 */
  installSource(
    source: PluginInstallSource,
    options?: PluginInstallOptions,
  ): Promise<PluginInstallResult>;
  /** 更新插件 */
  update(
    pluginId: string,
    sourcePath: string,
    options?: PluginInstallOptions,
  ): Promise<PluginInstallResult>;
  /** 按来源更新插件 */
  updateSource(
    pluginId: string,
    source: PluginInstallSource,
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
  /** 远程来源请求实现 */
  fetchImpl?: typeof fetch;
  /** 远程来源主机解析 */
  resolveHost?: ResolveHost;
  /** 注册表配置根目录，缺省为插件根目录 */
  marketplaceBaseDir?: string;
  /** 远程来源包大小上限 */
  maxSourceBytes?: number;
  /** 远程来源最大重定向次数 */
  maxSourceRedirects?: number;
}

/** 插件错误码 */
export type PluginErrorCode =
  | 'PLUGIN_INVALID_MANIFEST'
  | 'PLUGIN_ENGINE_UNSUPPORTED'
  | 'PLUGIN_ENGINE_INCOMPATIBLE'
  | 'PLUGIN_SOURCE_INVALID'
  | 'PLUGIN_SOURCE_UNSUPPORTED_URL'
  | 'PLUGIN_SOURCE_TOO_LARGE'
  | 'PLUGIN_SOURCE_DOWNLOAD_FAILED'
  | 'PLUGIN_SOURCE_REDIRECT_LIMIT'
  | 'PLUGIN_UPLOAD_INVALID_NAME'
  | 'PLUGIN_UPLOAD_TOO_LARGE'
  | 'PLUGIN_UPLOAD_EMPTY'
  | 'PLUGIN_REGISTRY_UNAVAILABLE'
  | 'PLUGIN_REGISTRY_ENTRY_NOT_FOUND'
  | 'PLUGIN_REGISTRY_REVOKED'
  | 'PLUGIN_REGISTRY_PACKAGE_MISSING'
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
