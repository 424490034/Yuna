import React from 'react';
import { t } from '../../../i18n';
import { DownloaderEmpty } from '../../../components/ui/Feedback';

/**
 * 通知空态
 * @returns 空态元素
 */
export const NotificationsEmpty: React.FC = () => {
  return (
    <DownloaderEmpty
      title={t('No notifications')}
      description={t('Completed, failed and engine events appear here')}
    />
  );
};
