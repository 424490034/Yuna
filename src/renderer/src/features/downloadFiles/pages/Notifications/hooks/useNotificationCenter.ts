import {
  useNotificationActions,
  type NotificationActionsResult,
} from './useNotificationActions';
import {
  useNotificationsFeed,
  type NotificationsFeedResult,
} from './useNotificationsFeed';

/** 通知中心聚合结果 */
export type NotificationCenterResult = NotificationsFeedResult &
  NotificationActionsResult;

/**
 * 通知中心状态聚合
 * @returns 通知中心状态与操作
 */
export const useNotificationCenter = (): NotificationCenterResult => {
  const feed = useNotificationsFeed();
  const actions = useNotificationActions({
    onlyUnread: feed.onlyUnread,
    setOnlyUnread: feed.setOnlyUnread,
    reload: feed.reload,
    isTaskMissing: feed.isTaskMissing,
    markTaskMissing: feed.markTaskMissing,
  });

  return {
    ...feed,
    ...actions,
  };
};
