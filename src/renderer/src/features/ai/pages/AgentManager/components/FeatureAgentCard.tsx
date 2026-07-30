// info 主 Agent 卡片 — 只读展示，不支持编辑/删除/作为子智能体调用
import React from 'react';
import styled from 'styled-components';
import { Tag } from 'antd';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import type { FeatureAgentItem } from '../../../../../apis/aiRuntime/subagent';
import { FloatingCard } from '../../../components/FloatingCard';

// info 浮动卡片容器（行式布局）
const Card = styled(FloatingCard)`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 20px;
  border-radius: 12px;
`;

// info 左侧信息区
const Info = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;
`;

// info Agent 图标
const Avatar = styled.span`
  font-size: 28px;
  line-height: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  border-radius: 8px;
  background: ${Color.PrimaryLight};
`;

// info 元信息区
const Meta = styled.div`
  display: flex;
  flex-direction: column;
  gap: 2px;
`;

// info Agent 名称
const AgentName = styled.span`
  font-size: ${FontSize.Medium};
  font-weight: 600;
  color: ${Color.TextColor};
`;

// info Agent ID
const AgentId = styled.span`
  font-size: ${FontSize.XSmall};
  color: ${Color.TextSecondary};
`;

// info 描述
const Desc = styled.span`
  font-size: ${FontSize.XSmall};
  color: ${Color.TextDesc};
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 400px;
`;

// info 状态标签
const StatusTag = styled(Tag)<{ $status: string }>`
  && {
    font-size: 11px;
    line-height: 18px;
    border-radius: 4px;
    color: ${({ $status }) =>
      $status === 'ready' ? Color.Success || '#52c41a' : Color.TextSecondary};
    background: ${({ $status }) =>
      $status === 'ready' ? 'rgba(82, 196, 26, 0.1)' : 'rgba(0, 0, 0, 0.04)'};
    border-color: ${({ $status }) =>
      $status === 'ready' ? 'rgba(82, 196, 26, 0.3)' : 'transparent'};
  }
`;

// info 右侧信息区
const RightSection = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;
`;

// info 主提示
const MainHint = styled.span`
  font-size: ${FontSize.XSmall};
  color: ${Color.TextSecondary};
`;

// info 主 Agent 卡片 Props
interface FeatureAgentCardProps {
  // info Agent 数据
  agent: FeatureAgentItem;
}

// info 主 Agent 卡片
export const FeatureAgentCard: React.FC<FeatureAgentCardProps> = ({
  agent,
}) => {
  // info 状态文本映射
  const statusLabel: Record<string, string> = {
    uninitialized: '未初始化',
    initializing: '初始化中',
    ready: '就绪',
    error: '异常',
    destroyed: '已销毁',
  };

  const label = statusLabel[agent.status] || agent.status;

  return (
    <Card style={{ marginBottom: 12 }}>
      <Info>
        <Avatar>{agent.avatar || '🤖'}</Avatar>
        <Meta>
          <AgentName>{agent.name}</AgentName>
          <AgentId>{agent.id}</AgentId>
          <Desc>{agent.description}</Desc>
        </Meta>
      </Info>
      <RightSection>
        <StatusTag $status={agent.status}>{label}</StatusTag>
        <MainHint>主 Agent</MainHint>
      </RightSection>
    </Card>
  );
};

export default FeatureAgentCard;
