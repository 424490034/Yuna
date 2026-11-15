import type { DownloadPluginNotifyEvent } from './types';

/** 通知监听器 */
export type DownloadPluginNotificationListener = (
  pluginId: string,
  event: DownloadPluginNotifyEvent,
) => void;

/** 当前监听器集合 */
const listeners = new Set<DownloadPluginNotificationListener>();

/**
 * 注册通知监听器
 * @param listener 监听器
 * @returns 取消注册函数
 */
export const addDownloadPluginNotificationListener = (
  listener: DownloadPluginNotificationListener,
): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/**
 * 投递插件通知
 * @param pluginId 插件标识
 * @param event 通知事件
 * @returns 是否已有监听器接收
 */
export const emitDownloadPluginNotification = (
  pluginId: string,
  event: DownloadPluginNotifyEvent,
): boolean => {
  listeners.forEach((listener) => {
    listener(pluginId, event);
  });
  return listeners.size > 0;
};
