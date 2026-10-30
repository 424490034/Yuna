// info AgentChatHeader — Agent 聊天视图头部（返回、Agent 名称、生成状态）
import React, { useMemo } from 'react';
import styled from 'styled-components';
import {
  ArrowLeftOutlined,
  LoadingOutlined,
  MessageOutlined,
} from '@ant-design/icons';
import { Button } from 'antd';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';

// info 导航栏
const Navbar = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 16px;
  border-bottom: 1px solid ${Color.BorderColorTwo};
  background: ${Color.BackgroundPrimary};
`;

// info 左侧分组
const LeftGroup = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
`;

// info Agent 名称标题
const AgentTitle = styled.h2`
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  font-size: ${FontSize.Large};
  font-weight: ${FontWeight.SemiBold};
  color: ${Color.TextColor};
`;

// info 标题图标
const TitleIcon = styled(MessageOutlined)`
  font-size: ${FontSize.Large};
  color: ${Color.Primary};
`;

// info 返回按钮
const BackButton = styled(Button)`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: ${FontSize.Medium};
`;

// info 生成中状态
const StreamStatus = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
`;

// info AgentChatHeader Props
export interface AgentChatHeaderProps {
  // info Agent 名称
  agentName: string;
  // info 返回列表回调（可选）
  onBack?: () => void;
  // info 是否正在生成
  streaming: boolean;
}

// info Agent 聊天头部
export const AgentChatHeader: React.FC<AgentChatHeaderProps> = ({
  agentName,
  onBack,
  streaming,
}) => {
  // info 生成中状态节点（无生成时不占位）
  const streamNode = useMemo(
    () =>
      streaming ? (
        <StreamStatus data-testid="agent-streaming">
          <LoadingOutlined />
          生成中…
        </StreamStatus>
      ) : null,
    [streaming],
  );

  return (
    <Navbar>
      <LeftGroup>
        {onBack && (
          <BackButton onClick={onBack} data-testid="back-btn">
            <ArrowLeftOutlined />
            返回
          </BackButton>
        )}
        <AgentTitle>
          <TitleIcon />
          {agentName}
        </AgentTitle>
      </LeftGroup>
      {streamNode}
    </Navbar>
  );
};

export default AgentChatHeader;
