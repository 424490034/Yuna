// info MessageHeader — 消息头部组件
// info 显示头像、模型名、用户名、时间戳等

import React, { useMemo } from 'react';
import { Avatar } from 'antd';
import { UserOutlined, RobotOutlined } from '@ant-design/icons';
import styled from 'styled-components';
import { FontSize } from '../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../styles/FontWeight';
import type { YuanUIMessage } from '../../../types/message';

// info 头部容器
const HeaderContainer = styled.div`
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 4px 0;
`;

// info 头像区域
const AvatarWrap = styled.div`
  flex-shrink: 0;
  margin-top: 2px;
`;

// info 信息列
const InfoColumn = styled.div`
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
`;

// info 顶部行（用户名 + 模型名 + 时间戳）
const TopRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

// info 用户名
const Username = styled.span`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  color: var(--text-primary);
`;

// info 模型名
const ModelName = styled.span`
  font-size: ${FontSize.Small};
  color: var(--text-tertiary);
`;

// info 时间戳
const Timestamp = styled.span`
  font-size: ${FontSize.Small};
  color: var(--text-quaternary);
  margin-left: auto;
`;

// info 内容槽
const ContentSlot = styled.div`
  width: 100%;
`;

// info 消息头部 Props
export interface MessageHeaderProps {
  message: YuanUIMessage;
  /** 自定义内容区域（替代默认的内容渲染） */
  contentSlot?: React.ReactNode;
  /** 自定义底部操作栏区域 */
  footerSlot?: React.ReactNode;
  /** 是否显示模型标识 */
  showModelIdentity?: boolean;
}

/**
 * MessageHeader — 消息头部组件。
 *
 * 采用 Slot 模式设计：
 * - contentSlot：消息主体内容区域
 * - footerSlot：底部操作栏区域
 */
export const MessageHeader: React.FC<MessageHeaderProps> = ({
  message,
  contentSlot,
  footerSlot,
  showModelIdentity = false,
}) => {
  // info 格式化时间戳
  const timeStr = useMemo(() => {
    const date = new Date(message.createdAt);
    const hours = String(date.getHours()).padStart(2, '0');
    const minutes = String(date.getMinutes()).padStart(2, '0');
    return `${hours}:${minutes}`;
  }, [message.createdAt]);

  // info 根据角色确定头像
  const avatarIcon =
    message.role === 'user' ? <UserOutlined /> : <RobotOutlined />;
  const avatarStyle =
    message.role === 'user'
      ? { backgroundColor: 'var(--primary)', color: '#fff' }
      : {
          backgroundColor: 'var(--background-secondary)',
          color: 'var(--text-primary)',
        };

  // info 用户名
  const username = message.role === 'user' ? 'You' : 'Assistant';

  // info 模型名
  const modelName = message.metadata?.modelSnapshot?.modelId;

  return (
    <HeaderContainer>
      <AvatarWrap>
        <Avatar size={28} icon={avatarIcon} style={avatarStyle} />
      </AvatarWrap>
      <InfoColumn>
        <TopRow>
          <Username>{username}</Username>
          {showModelIdentity && modelName && <ModelName>{modelName}</ModelName>}
          <Timestamp>{timeStr}</Timestamp>
        </TopRow>
        {contentSlot && <ContentSlot>{contentSlot}</ContentSlot>}
        {footerSlot && <ContentSlot>{footerSlot}</ContentSlot>}
      </InfoColumn>
    </HeaderContainer>
  );
};
