import React from 'react';
import { CheckCheck, ListFilter, Trash2 } from 'lucide-react';
import { t } from '../../../i18n';
import {
  Toolbar,
  ToolbarButton,
  ToolbarGroup,
} from '../../../components/Shell/Toolbar';
import type { NotificationsToolbarProps } from '../types';

/**
 * 通知工具栏
 * @param props 工具栏属性
 * @returns 工具栏元素
 */
export const NotificationsToolbar: React.FC<NotificationsToolbarProps> = ({
  onlyUnread,
  unread,
  total,
  busy,
  onToggleUnread,
  onMarkAll,
  onRequestClear,
}: NotificationsToolbarProps) => {
  return (
    <Toolbar>
      <ToolbarGroup>
        <ToolbarButton
          label={onlyUnread ? t('Show all') : t('Unread only')}
          icon={<ListFilter />}
          disabled={busy}
          onClick={onToggleUnread}
        />
        <ToolbarButton
          label={t('Mark all read')}
          icon={<CheckCheck />}
          disabled={unread === 0 || busy}
          onClick={onMarkAll}
        />
        <ToolbarButton
          label={t('Clear notifications')}
          icon={<Trash2 />}
          disabled={total === 0 || busy}
          onClick={onRequestClear}
        />
      </ToolbarGroup>
    </Toolbar>
  );
};
