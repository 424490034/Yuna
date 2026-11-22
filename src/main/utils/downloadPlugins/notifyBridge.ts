import { IpcMainKey } from '../../consts';
import { broadcastToAllWindows } from '../nodeServer/utils/ipcBroadcast';
import type { Aria2PluginNotificationPayload } from '../aria2/types/monitor';
import type { DownloadPluginNotifyEvent } from './types';

/**
 * 广播插件站内通知
 * @param pluginId 插件标识
 * @param event 通知事件
 */
export const broadcastDownloadPluginNotification = (
  pluginId: string,
  event: DownloadPluginNotifyEvent,
): void => {
  const data: Aria2PluginNotificationPayload = {
    pluginId,
    ...event,
    time: Date.now(),
  };
  broadcastToAllWindows(null, IpcMainKey.Aria2MonitorEvent, {
    type: 'plugin-notification',
    data,
  });
};
