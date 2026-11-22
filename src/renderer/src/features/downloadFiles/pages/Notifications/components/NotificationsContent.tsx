import React from 'react';
import { t } from '../../../i18n';
import { PanelShell } from '../../../components/Shell/PanelShell';
import { Spinner } from '../../../components/ui/Feedback';
import { useRelativeTime } from '../hooks/useRelativeTime';
import type { NotificationsContentProps } from '../types';
import { ClearNotificationsDialog } from './ClearNotificationsDialog';
import { NotificationErrorBanner } from './NotificationErrorBanner';
import { NotificationErrorState } from './NotificationErrorState';
import { NotificationList } from './NotificationList';
import { NotificationsEmpty } from './NotificationsEmpty';
import { NotificationsFooter } from './NotificationsFooter';
import { NotificationsToolbar } from './NotificationsToolbar';

/**
 * 通知中心内容
 * @param props 内容属性
 * @returns 通知中心内容元素
 */
export const NotificationsContent: React.FC<NotificationsContentProps> = ({
  onlyUnread,
  busy,
  clearing,
  clearConfirmOpen,
  clearError,
  retrying,
  items,
  unread,
  loadPending,
  hasError,
  hasNotifications,
  loadErrorText,
  isTaskMissing,
  onToggleUnread,
  onMarkAll,
  onRequestClear,
  onCancelClear,
  onConfirmClear,
  onRetryLoad,
  onOpen,
  onRemove,
}: NotificationsContentProps) => {
  // 分钟级刷新的当前时间戳
  const now = useRelativeTime();

  return (
    <PanelShell
      title={t('Notification center')}
      actions={
        <NotificationsToolbar
          onlyUnread={onlyUnread}
          unread={unread}
          total={items.length}
          busy={busy}
          onToggleUnread={onToggleUnread}
          onMarkAll={onMarkAll}
          onRequestClear={onRequestClear}
        />
      }
      footer={<NotificationsFooter unread={unread} total={items.length} />}
    >
      {hasError && hasNotifications ? (
        <NotificationErrorBanner
          message={loadErrorText}
          retrying={retrying}
          onRetry={onRetryLoad}
        />
      ) : null}
      {loadPending ? (
        <Spinner $size={16} />
      ) : hasError && !hasNotifications ? (
        <NotificationErrorState
          message={loadErrorText}
          retrying={retrying}
          onRetry={onRetryLoad}
        />
      ) : items.length === 0 ? (
        <NotificationsEmpty />
      ) : (
        <NotificationList
          items={items}
          now={now}
          busy={busy}
          isTaskMissing={isTaskMissing}
          onOpen={onOpen}
          onRemove={onRemove}
        />
      )}
      <ClearNotificationsDialog
        open={clearConfirmOpen}
        count={items.length}
        loading={clearing}
        error={clearError}
        onConfirm={onConfirmClear}
        onCancel={onCancelClear}
      />
    </PanelShell>
  );
};
