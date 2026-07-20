// info 预置子智能体卡片 — 查看详情 + 编辑
import React, { useCallback } from 'react';
import styled from 'styled-components';
import { Button, Tag } from 'antd';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import type { SubagentConfig } from '../../../../../../../main/utils/aiRuntime/agents/subagents/types';

const Card = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 20px;
  border-radius: 12px;
  border: 1px solid ${Color.BorderColorTwo};
  background: rgba(255, 255, 255, 0.5);
  transition: all 0.2s;
`;

const Info = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;
`;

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

const Meta = styled.div`
  display: flex;
  flex-direction: column;
  gap: 2px;
`;

const AgentName = styled.span`
  font-size: ${FontSize.Medium};
  font-weight: 600;
  color: ${Color.TextColor};
`;

const AgentId = styled.span`
  font-size: ${FontSize.XSmall};
  color: ${Color.TextSecondary};
`;

const InfoRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 4px;
`;

const Desc = styled.span`
  font-size: ${FontSize.XSmall};
  color: ${Color.TextDesc};
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 400px;
`;

const Actions = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;
`;

interface BuiltinAgentCardProps {
  agent: SubagentConfig;
  onEdit: (agent: SubagentConfig) => void;
  onShowDetail: (agent: SubagentConfig) => void;
}

export const BuiltinAgentCard: React.FC<BuiltinAgentCardProps> = ({
  agent,
  onEdit,
  onShowDetail,
}) => {
  const handleEdit = useCallback(() => onEdit(agent), [agent, onEdit]);
  const handleShowDetail = useCallback(() => onShowDetail(agent), [agent, onShowDetail]);

  return (
    <Card>
      <Info>
        <Avatar>{agent.avatar || '🤖'}</Avatar>
        <Meta>
          <AgentName>{agent.name}</AgentName>
          <AgentId>{agent.id}</AgentId>
          <Desc title={agent.whenToCall}>{agent.whenToCall}</Desc>
          <InfoRow>
            {agent.callableAsSubagent && (
              <Tag color="blue" style={{ fontSize: 11, lineHeight: '18px' }}>子</Tag>
            )}
            <span style={{ color: Color.TextSecondary, fontSize: FontSize.XSmall }}>
              禁用工具：{agent.disabledTools.length} 个
            </span>
          </InfoRow>
        </Meta>
      </Info>
      <Actions>
        <Button size="small" type="link" onClick={handleShowDetail}>详情</Button>
        <Button size="small" onClick={handleEdit}>编辑</Button>
      </Actions>
    </Card>
  );
};