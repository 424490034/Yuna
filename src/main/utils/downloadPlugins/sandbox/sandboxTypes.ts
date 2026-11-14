import type {
  DownloadPluginCapabilityName,
  DownloadPluginConfig,
  DownloadPluginHookName,
} from '../types';

/** 沙箱默认执行超时（毫秒） */
export const DEFAULT_SANDBOX_TIMEOUT_MS = 2000;

/** 沙箱默认内存上限（字节） */
export const DEFAULT_SANDBOX_MEMORY_BYTES = 16 * 1024 * 1024;

/** 宿主调用桥上限（字节） */
export const MAX_SANDBOX_BRIDGE_BYTES = 2 * 1024 * 1024;

/** 宿主调用桥头部长度（字节） */
export const SANDBOX_BRIDGE_HEADER_BYTES = 16;

/** 宿主同步调用函数 */
export type SandboxHostCall = (
  operation: string,
  payloadJson: string,
) => Promise<string>;

/** 沙箱钩子执行请求 */
export interface SandboxHookRequest {
  /** 插件标识 */
  pluginId: string;
  /** 钩子名称 */
  hook: DownloadPluginHookName;
  /** 钩子上下文 */
  context: unknown;
  /** 插件配置 */
  config: DownloadPluginConfig;
  /** 已声明能力 */
  permissions: DownloadPluginCapabilityName[];
  /** 脚本源码 */
  scriptSource: string;
  /** 元数据作用域 */
  scopeId: string;
  /** 执行超时（毫秒） */
  timeoutMs?: number;
  /** 内存上限（字节） */
  memoryLimitBytes?: number;
}

/** 沙箱命令执行请求 */
export interface SandboxCommandRequest
  extends Omit<SandboxHookRequest, 'hook' | 'context'> {
  /** 命令标识 */
  commandId: string;
  /** 命令载荷 */
  payload: unknown;
}

/** 插件沙箱接口 */
export interface PluginSandbox {
  /** 执行钩子并返回结果 */
  runHook(request: SandboxHookRequest, host: SandboxHostCall): Promise<unknown>;
  /** 执行命令并返回结果 */
  runCommand(
    request: SandboxCommandRequest,
    host: SandboxHostCall,
  ): Promise<unknown>;
}
