import type { LogicFuncProps } from '../../../router';
import { aria2Logger } from '../../../../logger';
import { getAria2HistoryStore } from '../../../../aria2/storage/Aria2HistoryStore';
import { Aria2Monitor } from '../../../../aria2/monitor/Aria2Monitor';

/**
 * 删除通知请求参数
 */
export interface RemoveNotificationRequest {
  /** 通知主键 */
  id: number;
}

/**
 * 删除通知响应
 */
export interface RemoveNotificationResponse {
  /** 是否删除成功 */
  removed: boolean;
  /** 未读数量 */
  unread: number;
}

type RemoveNotificationProps = LogicFuncProps<
  RemoveNotificationRequest,
  RemoveNotificationResponse
>;

/**
 * 删除单条通知
 */
export default async function removeNotification({
  requestBody,
}: RemoveNotificationProps): Promise<RemoveNotificationResponse> {
  const { id } = requestBody.body;
  if (typeof id !== 'number') {
    throw new Error('通知标识无效');
  }
  const store = getAria2HistoryStore();
  const removed = store.removeNotification(id);

  if (removed) {
    Aria2Monitor.notifyNotificationsChanged();
  }
  aria2Logger.info('[Aria2-Server] 删除通知:', { id, removed });

  return {
    removed,
    unread: store.countUnread(Aria2Monitor.getHiddenNotificationKinds()),
  };
}
