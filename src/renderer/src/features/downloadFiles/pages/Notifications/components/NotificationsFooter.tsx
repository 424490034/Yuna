import React from 'react';
import { t } from '../../../i18n';
import { FooterBar } from '../styles';
import type { NotificationsFooterProps } from '../types';

/**
 * 通知底部统计
 * @param props 统计属性
 * @returns 底部统计元素
 */
export const NotificationsFooter: React.FC<NotificationsFooterProps> = ({
  unread,
  total,
}: NotificationsFooterProps) => {
  return (
    <FooterBar>
      <span>
        {unread} {t('unread')}
      </span>
      <span>
        {t('Total')} {total} {t('notifications')}
      </span>
    </FooterBar>
  );
};
