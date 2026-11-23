import React from 'react';
import { NotificationRow } from './NotificationRow';
import { ListRoot } from '../styles';
import type { NotificationListProps } from '../types';

/**
 * 通知列表
 * @param props 列表属性
 * @returns 通知列表元素
 */
export const NotificationList: React.FC<NotificationListProps> = ({
  items,
  now,
  busy,
  isTaskMissing,
  onOpen,
  onRemove,
}: NotificationListProps) => {
  return (
    <ListRoot>
      {items.map((item) => (
        <NotificationRow
          key={item.id}
          item={item}
          now={now}
          busy={busy}
          missing={isTaskMissing(item)}
          onOpen={onOpen}
          onRemove={onRemove}
        />
      ))}
    </ListRoot>
  );
};
