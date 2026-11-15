import type {
  DownloadPluginApi,
  DownloadPluginLogEntry,
} from './capabilityTypes';
import type {
  DownloadPluginConfig,
  DownloadPluginConfigField,
  DownloadPluginManifest,
} from './manifestTypes';
import type { PluginGrantsMap } from './permissionTypes';

/** 下载任务类型 */
export type DownloadPluginTaskType = 'uri' | 'torrent' | 'metalink';

/** 引擎选项值 */
export type DownloadPluginOptionValue = string | string[];

/** 引擎选项集合 */
export type DownloadPluginOptions = Record<
  string,
  DownloadPluginOptionValue
>;

/** 创建任务前的插件请求 */
export interface BeforeCreatePluginRequest {
  /** 任务类型 */
  taskType: DownloadPluginTaskType;
  /** 下载链接 */
  uris: string[];
  /** 输出文件名 */
  outs?: string[];
  /** 保存目录 */
  saveDir: string;
  /** 引擎选项 */
  options?: DownloadPluginOptions;
  /** 请求头 */
  headers?: Record<string, string>;
}

/** 创建任务前的插件效果 */
export interface BeforeCreatePluginEffects {
  /** 变更后的链接 */
  uris?: string[];
  /** 变更后的输出文件名 */
  outs?: string[];
  /** 变更后的保存目录 */
  saveDir?: string;
  /** 变更后的引擎选项 */
  options?: DownloadPluginOptions;
  /** 变更后的请求头 */
  headers?: Record<string, string>;
}

/** 创建任务前钩子执行错误 */
export interface DownloadPluginHookError {
  /** 插件标识 */
  pluginId: string;
  /** 错误信息 */
  message: string;
}

/** 创建任务前钩子执行结果 */
export interface BeforeCreatePluginResult {
  /** 合并后的请求 */
  request: BeforeCreatePluginRequest;
  /** 成功生效的插件 */
  appliedPlugins: string[];
  /** 被隔离的错误 */
  errors: DownloadPluginHookError[];
}

/** 下载插件任务快照 */
export interface DownloadPluginTaskSnapshot {
  /** 任务标识 */
  gid: string;
  /** 任务名称 */
  name: string;
  /** 任务状态 */
  status: string;
  /** 保存目录 */
  dir: string;
  /** 文件路径 */
  filePath: string;
  /** BT 信息哈希 */
  infoHash: string;
  /** 总字节数 */
  totalLength: number;
  /** 已下载字节数 */
  completedLength: number;
  /** 错误码 */
  errorCode: string;
  /** 错误信息 */
  errorMessage: string;
  /** 创建时间 */
  createdAt: number;
}

/** 任务完成钩子上下文 */
export interface TerminalHookContext {
  /** 任务快照 */
  task: DownloadPluginTaskSnapshot;
  /** 完成后的文件路径 */
  filePath: string;
  /** 错误描述 */
  error?: {
    /** 错误码 */
    code: string;
    /** 错误信息 */
    message: string;
  };
}

/** 创建任务前钩子函数 */
export type BeforeCreatePluginHook = (
  context: BeforeCreatePluginRequest,
  api: DownloadPluginApi,
) => BeforeCreatePluginEffects | void | Promise<BeforeCreatePluginEffects | void>;

/** 终止态钩子函数 */
export type TerminalPluginHook = (
  context: TerminalHookContext,
  api: DownloadPluginApi,
) => void | Promise<void>;

/** 完成前钩子效果 */
export interface BeforeFinalizePluginEffects {
  /** 变更后的任务文件路径 */
  filePath?: string;
}

/** 完成前钩子函数 */
export type BeforeFinalizePluginHook = (
  context: TerminalHookContext,
  api: DownloadPluginApi,
) => BeforeFinalizePluginEffects | void | Promise<BeforeFinalizePluginEffects | void>;

/** 插件命令处理器 */
export type DownloadPluginCommandHandler = (
  payload: unknown,
  api: DownloadPluginApi,
) => unknown | Promise<unknown>;

/** 下载插件定义 */
export interface DownloadPluginDefinition {
  /** 插件清单 */
  manifest: DownloadPluginManifest;
  /** 创建任务前钩子 */
  beforeCreate?: BeforeCreatePluginHook;
  /** 任务完成前钩子 */
  beforeFinalize?: BeforeFinalizePluginHook;
  /** 任务完成钩子 */
  afterComplete?: TerminalPluginHook;
  /** 任务失败钩子 */
  onError?: TerminalPluginHook;
  /** 命令处理器 */
  commands?: Record<string, DownloadPluginCommandHandler>;
}

/** 插件描述信息 */
export interface DownloadPluginDescriptor {
  /** 插件清单 */
  manifest: DownloadPluginManifest;
  /** 是否启用 */
  enabled: boolean;
  /** 当前配置 */
  config: DownloadPluginConfig;
  /** 配置字段 */
  configFields: DownloadPluginConfigField[];
  /** 可选权限授予记录 */
  grants?: PluginGrantsMap;
  /** 最近日志 */
  logs: DownloadPluginLogEntry[];
}
