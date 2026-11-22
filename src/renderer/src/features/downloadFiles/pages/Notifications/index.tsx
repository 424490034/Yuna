import React from 'react';
import { NotificationsContent } from './components/NotificationsContent';
import { useNotificationCenter } from './hooks/useNotificationCenter';

/**
 * 通知中心页
 * @returns 通知页元素
 */
export const NotificationsPage: React.FC = () => {
  const center = useNotificationCenter();

  return (
    <NotificationsContent
      onlyUnread={center.onlyUnread}
      busy={center.busy}
      clearing={center.clearing}
      clearConfirmOpen={center.clearConfirmOpen}
      clearError={center.clearError}
      retrying={center.retrying}
      items={center.items}
      unread={center.unread}
      loadPending={center.loadPending}
      hasError={center.hasError}
      hasNotifications={center.hasNotifications}
      loadErrorText={center.loadErrorText}
      isTaskMissing={center.isTaskMissing}
      onToggleUnread={() => void center.handleToggleUnread()}
      onMarkAll={() => void center.handleMarkAll()}
      onRequestClear={center.openClearConfirm}
      onCancelClear={center.handleCancelClear}
      onConfirmClear={() => void center.handleClear()}
      onRetryLoad={() => void center.handleRetryLoad()}
      onOpen={center.handleOpen}
      onRemove={center.handleRemove}
    />
  );
};
