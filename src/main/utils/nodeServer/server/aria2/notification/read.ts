import type { LogicFuncProps } from '../../../router';
import { aria2Logger } from '../../../../logger';
import { getAria2HistoryStore } from '../../../../aria2/storage/Aria2HistoryStore';
import { Aria2Monitor } from '../../../../aria2/monitor/Aria2Monitor';

/**
 * 标记通知已读请求参数
 */
export interface MarkNotificationReadRequest {
  /** 指定通知主键 */
  id?: number;
  /** 是否全部标记 */
  all?: boolean;
}

/**
 * 标记通知已读响应
 */
export interface MarkNotificationReadResponse {
  /** 是否有变化 */
  changed: boolean;
  /** 未读数量 */
  unread: number;
}

type MarkNotificationReadProps = LogicFuncProps<
  MarkNotificationReadRequest,
  MarkNotificationReadResponse
>;

/**
 * 标记通知已读
 */
export default async function markNotificationRead({
  requestBody,
}: MarkNotificationReadProps): Promise<MarkNotificationReadResponse> {
  const { id, all = false } = requestBody.body;
  if (!all && typeof id !== 'number') {
    throw new Error('通知标识无效');
  }
  const store = getAria2HistoryStore();
  const hiddenKinds = Aria2Monitor.getHiddenNotificationKinds();
  let changed = false;

  if (all) {
    changed = store.markAllRead(hiddenKinds);
  } else if (typeof id === 'number') {
    changed = store.markRead(id);
  }

  if (changed) {
    Aria2Monitor.notifyNotificationsChanged();
  }
  aria2Logger.info('[Aria2-Server] 标记通知已读:', { id, all, changed });

  return { changed, unread: store.countUnread(hiddenKinds) };
}
