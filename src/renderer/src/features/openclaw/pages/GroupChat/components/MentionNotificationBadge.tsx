/**
 * 未读提及徽章组件
 * 显示未读提及数量，支持点击打开通知面板
 * 参照Botgroup.chat的通知徽章设计
 */
import React, { useCallback } from 'react';
import styled from 'styled-components';
import { ThemeColor as WhiteColor } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';
import { useMentionStore } from '../stores/mentionStore';
import { BellOutlined } from '@ant-design/icons';

/* 徽章容器 */
const BadgeWrapper = styled.div`
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  padding: 4px 8px;
  border-radius: 6px;
  transition: background-color 0.15s ease;

  &:hover {
    background: ${WhiteColor.PrimaryLight};
  }
`;

/* 图标 */
const BellIcon = styled(BellOutlined)`
  font-size: 16px;
  color: ${WhiteColor.TextSecondary};
`;

/* 未读计数徽标 */
const CountBadge = styled.span<{ $count: number }>`
  position: absolute;
  top: 0;
  right: 2px;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  border-radius: 8px;
  background: ${WhiteColor.Error};
  color: ${WhiteColor.White};
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.Medium};
  line-height: 16px;
  text-align: center;
  pointer-events: none;
  display: ${({ $count }) => ($count > 0 ? 'inline-block' : 'none')};
`;

/* 组件属性 */
interface MentionNotificationBadgeProps {
  /* 当前房间ID */
  roomId: string;
  /* 点击回调 */
  onClick: () => void;
}

/**
 * 未读提及徽章组件
 */
export const MentionNotificationBadge: React.FC<MentionNotificationBadgeProps> = ({
  roomId,
  onClick,
}) => {
  /* Store */
  const unreadMentionCount = useMentionStore((s) => s.unreadMentionCount);

  /* 当前房间未读数 */
  const count = unreadMentionCount[roomId] ?? 0;

  /* 显示文本 */
  const displayText = count > 99 ? '99+' : String(count);

  /* 点击处理 */
  const handleClick = useCallback(() => {
    onClick();
  }, [onClick]);

  return (
    <BadgeWrapper onClick={handleClick}>
      <BellIcon />
      <CountBadge $count={count}>{displayText}</CountBadge>
    </BadgeWrapper>
  );
};
