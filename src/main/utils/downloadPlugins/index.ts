import path from 'node:path';
import { getUserDataPath } from '../aria2/utils';
import { aria2Logger } from '../logger';
import {
  createFinalizeJournal,
  recoverFinalizeJournal,
} from './finalizeJournal';
import { subscribeDownloadPluginTasks } from './monitorBridge';
import { broadcastDownloadPluginNotification } from './notifyBridge';
import { addDownloadPluginNotificationListener } from './notifyHub';
import { createPluginPermissionResolver } from './permissionsStore';
import {
  disposeDownloadPluginRegistry,
  getDownloadPluginRegistry,
  getDownloadPluginRegistryAsync,
} from './registryAccess';
import { createDownloadPluginRuntime } from './runtime';
import type { DownloadPluginRuntime } from './runtime';
import type {
  BeforeCreatePluginRequest,
  BeforeCreatePluginResult,
} from './types';

/** 运行时的单例 */
let runtime: DownloadPluginRuntime | null = null;

/** 取消监控订阅 */
let unsubscribe: (() => void) | null = null;

/** 取消通知监听 */
let unsubscribeNotify: (() => void) | null = null;

export {
  getDownloadPluginRegistry,
  getDownloadPluginRegistryAsync,
} from './registryAccess';

/**
 * 读取插件运行时
 * @returns 插件运行时
 */
export const getDownloadPluginRuntime = (): DownloadPluginRuntime => {
  if (!runtime) {
    const currentRegistry = getDownloadPluginRegistry();
    void getDownloadPluginRegistryAsync();
    const finalizeJournal = createFinalizeJournal(
      path.resolve(
        getUserDataPath(),
        './aria2',
        'plugin-finalize-journal.json',
      ),
    );
    recoverFinalizeJournal(finalizeJournal);
    runtime = createDownloadPluginRuntime({
      registry: currentRegistry,
      broadcast: broadcastDownloadPluginNotification,
      resolvePermissions: createPluginPermissionResolver(),
      finalizeJournal,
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
    unsubscribeNotify = addDownloadPluginNotificationListener(
      broadcastDownloadPluginNotification,
    );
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
    await getDownloadPluginRegistryAsync();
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
 * 执行下载插件命令
 * @param pluginId 插件标识
 * @param commandId 命令标识
 * @param payload 命令载荷
 * @returns 命令结果
 */
export const executeDownloadPluginCommand = async (
  pluginId: string,
  commandId: string,
  payload: unknown,
): Promise<unknown> => {
  await getDownloadPluginRegistryAsync();
  return getDownloadPluginRuntime().executeCommand(
    pluginId,
    commandId,
    payload,
  );
};

/**
 * 释放插件运行时（测试辅助）
 */
export const disposeDownloadPluginRuntime = (): void => {
  unsubscribe?.();
  unsubscribe = null;
  unsubscribeNotify?.();
  unsubscribeNotify = null;
  runtime?.dispose();
  runtime = null;
  disposeDownloadPluginRegistry();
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
