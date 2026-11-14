import {
  DEFAULT_SANDBOX_MEMORY_BYTES,
  DEFAULT_SANDBOX_TIMEOUT_MS,
} from './sandboxTypes';
import type {
  PluginSandbox,
  SandboxCommandRequest,
  SandboxHookRequest,
  SandboxHostCall,
} from './sandboxTypes';
import { loadQuickJsSandboxAssets } from './wasmAssets';
import { runSandboxWorker } from './workerRunner';

/** 沙箱最小执行超时（毫秒） */
const MIN_TIMEOUT_MS = 50;

/** 沙箱最大执行超时（毫秒） */
const MAX_TIMEOUT_MS = 30_000;

/** 沙箱最小内存上限（字节） */
const MIN_MEMORY_BYTES = 4 * 1024 * 1024;

/** 沙箱最大内存上限（字节） */
const MAX_MEMORY_BYTES = 64 * 1024 * 1024;

/** 沙箱构造参数 */
export interface QuickJsSandboxOptions {
  /** 默认执行超时 */
  timeoutMs?: number;
  /** 默认内存上限 */
  memoryLimitBytes?: number;
}

/** 沙箱执行公共参数 */
interface SandboxExecution {
  /** 插件标识 */
  pluginId: string;
  /** 配置 */
  config: SandboxHookRequest['config'];
  /** 权限 */
  permissions: SandboxHookRequest['permissions'];
  /** 脚本源码 */
  scriptSource: string;
  /** 作用域 */
  scopeId: string;
  /** 执行超时 */
  timeoutMs?: number;
  /** 内存上限 */
  memoryLimitBytes?: number;
}

/**
 * 归一化数值范围
 * @param value 输入值
 * @param fallback 默认值
 * @param min 最小值
 * @param max 最大值
 * @returns 合法值
 */
const clampNumber = (
  value: number | undefined,
  fallback: number,
  min: number,
  max: number,
): number => {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, Math.floor(value)));
};

/**
 * 创建 QuickJS 插件沙箱
 * @param options 沙箱参数
 * @returns 插件沙箱
 */
export const createQuickJsPluginSandbox = (
  options: QuickJsSandboxOptions = {},
): PluginSandbox => {
  /**
   * 执行沙箱入口
   * @param execution 公共参数
   * @param context 上下文
   * @param host 宿主调用
   * @param commandId 命令标识
   * @returns 执行结果
   */
  const execute = async (
    execution: SandboxExecution,
    context: unknown,
    host: SandboxHostCall,
    hookName: SandboxHookRequest['hook'],
    commandId?: string,
  ): Promise<unknown> => {
    const assets = await loadQuickJsSandboxAssets();
    return runSandboxWorker({
      assets,
      scriptSource: execution.scriptSource,
      hookName,
      commandId,
      contextJson: JSON.stringify(context ?? null),
      timeoutMs: clampNumber(
        execution.timeoutMs,
        options.timeoutMs ?? DEFAULT_SANDBOX_TIMEOUT_MS,
        MIN_TIMEOUT_MS,
        MAX_TIMEOUT_MS,
      ),
      memoryLimitBytes: clampNumber(
        execution.memoryLimitBytes,
        options.memoryLimitBytes ?? DEFAULT_SANDBOX_MEMORY_BYTES,
        MIN_MEMORY_BYTES,
        MAX_MEMORY_BYTES,
      ),
      host,
    });
  };

  return {
    runHook(
      request: SandboxHookRequest,
      host: SandboxHostCall,
    ): Promise<unknown> {
      return execute(request, request.context, host, request.hook);
    },
    runCommand(
      request: SandboxCommandRequest,
      host: SandboxHostCall,
    ): Promise<unknown> {
      return execute(
        request,
        request.payload,
        host,
        'beforeCreate',
        request.commandId,
      );
    },
  };
};
