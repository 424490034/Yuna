import { IpcMainKey } from '../../consts';
import { broadcastToAllWindows } from '../nodeServer/utils/ipcBroadcast';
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
  broadcastToAllWindows(null, IpcMainKey.Aria2MonitorEvent, {
    type: 'plugin-notification',
    data: { pluginId, ...event, time: Date.now() },
  });
};
