import type { LogicFuncProps } from '../../../router';
import { aria2Logger } from '../../../../logger';
import { getAria2HistoryStore } from '../../../../aria2/storage/Aria2HistoryStore';
import { Aria2Monitor } from '../../../../aria2/monitor/Aria2Monitor';

/**
 * 清空通知请求参数
 */
export type ClearNotificationsRequest = Record<string, never>;

/**
 * 清空通知响应
 */
export interface ClearNotificationsResponse {
  /** 是否已清空 */
  cleared: boolean;
}

type ClearNotificationsProps = LogicFuncProps<
  ClearNotificationsRequest,
  ClearNotificationsResponse
>;

/**
 * 清空全部通知
 */
export default async function clearNotifications(
  _props: ClearNotificationsProps,
): Promise<ClearNotificationsResponse> {
  getAria2HistoryStore().clearNotifications(
    Aria2Monitor.getHiddenNotificationKinds(),
  );
  Aria2Monitor.notifyNotificationsChanged();
  aria2Logger.info('[Aria2-Server] 清空通知');

  return { cleared: true };
}
