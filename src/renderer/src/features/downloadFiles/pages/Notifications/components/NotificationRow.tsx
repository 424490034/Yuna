import React from 'react';
import {
  CircleAlert,
  CircleCheck,
  Info,
  Trash2,
  TriangleAlert,
} from 'lucide-react';
import { t } from '../../../i18n';
import { formatRelativeTime } from '../hooks/useRelativeTime';
import {
  IconWrap,
  MissingBadge,
  RemoveButton,
  RowBody,
  RowContent,
  RowMeta,
  RowRoot,
  RowTime,
  RowTitle,
  UnreadDot,
} from '../styles';
import type { NotificationRowProps } from '../types';
import type { Aria2NotificationRecord } from '../../../../../../../main/utils/aria2/types/monitor';

/** 通知图标属性 */
interface NotificationIconProps {
  /** 通知记录 */
  item: Aria2NotificationRecord;
}

/**
 * 通知类型图标
 * @param props 图标属性
 * @returns 图标元素
 */
const NotificationIcon: React.FC<NotificationIconProps> = ({
  item,
}: NotificationIconProps) => {
  if (item.category === 'task-complete') {
    return (
      <IconWrap>
        <CircleCheck />
      </IconWrap>
    );
  }
  if (item.severity === 'error') {
    return (
      <IconWrap>
        <CircleAlert />
      </IconWrap>
    );
  }
  if (item.severity === 'warning') {
    return (
      <IconWrap>
        <TriangleAlert />
      </IconWrap>
    );
  }
  return (
    <IconWrap>
      <Info />
    </IconWrap>
  );
};

/**
 * 单条通知行
 * @param props 行属性
 * @returns 通知行元素
 */
export const NotificationRow: React.FC<NotificationRowProps> = ({
  item,
  now,
  busy,
  missing,
  onOpen,
  onRemove,
}: NotificationRowProps) => {
  return (
    <RowRoot $unread={!item.isRead}>
      <UnreadDot $visible={!item.isRead} />
      <NotificationIcon item={item} />
      <RowContent>
        <RowTitle
          type="button"
          $unread={!item.isRead}
          disabled={busy}
          onClick={() => onOpen(item)}
        >
          {item.title}
        </RowTitle>
        {item.body ? <RowBody>{item.body}</RowBody> : null}
      </RowContent>
      <RowMeta>
        <RowTime dateTime={new Date(item.createTime).toISOString()}>
          {formatRelativeTime(item.createTime, now)}
        </RowTime>
        {missing ? <MissingBadge>{t('Task removed')}</MissingBadge> : null}
      </RowMeta>
      <RemoveButton
        type="button"
        aria-label={t('Delete notification')}
        disabled={busy}
        onClick={() => onRemove(item)}
      >
        <Trash2 />
      </RemoveButton>
    </RowRoot>
  );
};
