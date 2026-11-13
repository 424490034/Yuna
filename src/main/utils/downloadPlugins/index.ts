import { aria2Logger } from '../logger';
import { BUILTIN_DOWNLOAD_PLUGINS } from './builtin';
import { subscribeDownloadPluginTasks } from './monitorBridge';
import { broadcastDownloadPluginNotification } from './notifyBridge';
import { createDownloadPluginRegistry } from './registry';
import type { DownloadPluginRegistry } from './registry';
import { createDownloadPluginRuntime } from './runtime';
import type { DownloadPluginRuntime } from './runtime';
import { createDownloadPluginStore } from './store';
import type {
  BeforeCreatePluginRequest,
  BeforeCreatePluginResult,
} from './types';

/** 注册表单例 */
let registry: DownloadPluginRegistry | null = null;

/** 运行时的单例 */
let runtime: DownloadPluginRuntime | null = null;

/** 取消监控订阅 */
let unsubscribe: (() => void) | null = null;

/**
 * 读取插件注册表
 * @returns 插件注册表
 */
export const getDownloadPluginRegistry = (): DownloadPluginRegistry => {
  if (!registry) {
    registry = createDownloadPluginRegistry({
      store: createDownloadPluginStore(),
      definitions: BUILTIN_DOWNLOAD_PLUGINS,
    });
  }
  return registry;
};

/**
 * 读取插件运行时
 * @returns 插件运行时
 */
export const getDownloadPluginRuntime = (): DownloadPluginRuntime => {
  if (!runtime) {
    const currentRegistry = getDownloadPluginRegistry();
    runtime = createDownloadPluginRuntime({
      registry: currentRegistry,
      broadcast: broadcastDownloadPluginNotification,
    });
    unsubscribe = subscribeDownloadPluginTasks((tasks) => {
      try {
        runtime?.handleTasks(tasks);
      } catch (error) {
        aria2Logger.warn(
          '[Yuna-Aria2] download plugin task dispatch failed:',
          (error as Error).message,
        );
      }
    });
  }
  return runtime;
};

/**
 * 执行创建任务前插件钩子
 * 任何异常均被隔离，返回原始请求以保障下载不被阻断
 * @param request 创建任务请求
 * @returns 插件执行结果
 */
export const applyBeforeCreatePluginHooks = async (
  request: BeforeCreatePluginRequest,
): Promise<BeforeCreatePluginResult> => {
  try {
    return await getDownloadPluginRuntime().applyBeforeCreate(request);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    aria2Logger.warn(
      '[Yuna-Aria2] download plugin beforeCreate failed:',
      message,
    );
    return {
      request,
      appliedPlugins: [],
      errors: [{ pluginId: 'download-plugin-runtime', message }],
    };
  }
};

/**
 * 释放插件运行时（测试辅助）
 */
export const disposeDownloadPluginRuntime = (): void => {
  unsubscribe?.();
  unsubscribe = null;
  runtime?.dispose();
  runtime = null;
  registry = null;
};

export type { DownloadPluginRegistry } from './registry';
export type { DownloadPluginRuntime } from './runtime';
export type {
  BeforeCreatePluginEffects,
  BeforeCreatePluginRequest,
  BeforeCreatePluginResult,
  DownloadPluginDescriptor,
  DownloadPluginHookName,
  DownloadPluginLogEntry,
  DownloadPluginManifest,
  DownloadPluginTaskSnapshot,
  DownloadPluginTaskType,
} from './types';
