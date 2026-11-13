import type { LogicFuncProps } from '../../../router';
import { aria2Logger } from '../../../../logger';
import { getAria2HistoryStore } from '../../../../aria2/storage/Aria2HistoryStore';
import { Aria2Monitor } from '../../../../aria2/monitor/Aria2Monitor';
import type { Aria2NotificationRecord } from '../../../../aria2/types/monitor';

/**
 * 通知查询请求参数
 */
export interface QueryNotificationsRequest {
  /** 最大条数 */
  limit?: number;
  /** 是否仅未读 */
  onlyUnread?: boolean;
}

/**
 * 通知查询响应
 */
export interface QueryNotificationsResponse {
  /** 通知列表 */
  list: Aria2NotificationRecord[];
  /** 未读数量 */
  unread: number;
}

type QueryNotificationsProps = LogicFuncProps<
  QueryNotificationsRequest,
  QueryNotificationsResponse
>;

/**
 * 查询通知列表
 */
export default async function queryNotifications({
  requestBody,
}: QueryNotificationsProps): Promise<QueryNotificationsResponse> {
  const { limit = 100, onlyUnread = false } = requestBody.body;
  const safeLimit = Math.min(500, Math.max(1, Number(limit) || 100));
  const store = getAria2HistoryStore();
  const hiddenKinds = Aria2Monitor.getHiddenNotificationKinds();
  aria2Logger.info('[Aria2-Server] 查询通知列表');

  return {
    list: store.queryNotifications(
      safeLimit,
      Boolean(onlyUnread),
      hiddenKinds,
    ),
    unread: store.countUnread(hiddenKinds),
  };
}
