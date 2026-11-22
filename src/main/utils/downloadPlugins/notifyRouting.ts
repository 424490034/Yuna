import { aria2Logger } from '../logger';
import { Aria2Monitor } from '../aria2/monitor/Aria2Monitor';
import { broadcastDownloadPluginNotification } from './notifyBridge';
import { addDownloadPluginNotificationListener } from './notifyHub';
import type { DownloadPluginNotifyEvent } from './types';

/** 通知监听取消函数 */
let unsubscribe: (() => void) | null = null;

/**
 * 将插件通知写入站内通知中心并广播 IPC
 * @param pluginId 插件标识
 * @param event 通知事件
 */
export const routeDownloadPluginNotification = (
  pluginId: string,
  event: DownloadPluginNotifyEvent,
): void => {
  broadcastDownloadPluginNotification(pluginId, event);
  try {
    Aria2Monitor.addPluginNotification(pluginId, event);
  } catch (error) {
    aria2Logger.warn(
      '[Yuna-Aria2] plugin notification persist failed:',
      (error as Error).message,
    );
  }
};

/**
 * 注册插件通知监听
 * 重复调用不会产生多个监听
 */
export const bindDownloadPluginNotifications = (): void => {
  if (unsubscribe) {
    return;
  }
  unsubscribe = addDownloadPluginNotificationListener(
    routeDownloadPluginNotification,
  );
};

/**
 * 释放插件通知监听
 */
export const disposeDownloadPluginNotifications = (): void => {
  unsubscribe?.();
  unsubscribe = null;
};
