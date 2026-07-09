// info 自定义子智能体卡片 — 编辑/删除 + 调用权限标签
import React, { useCallback } from 'react';
import styled from 'styled-components';
import { Button, Popconfirm, Tag } from 'antd';
import { EditOutlined, DeleteOutlined, RobotOutlined } from '@ant-design/icons';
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
`;

const Actions = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

interface CustomAgentCardProps {
  agent: SubagentConfig;
  onEdit: (agent: SubagentConfig) => void;
  onDelete: (agentId: string) => Promise<void>;
  onShowDetail: (agent: SubagentConfig) => void;
}

export const CustomAgentCard: React.FC<CustomAgentCardProps> = ({
  agent,
  onEdit,
  onDelete,
  onShowDetail,
}) => {
  const handleEdit = useCallback(() => onEdit(agent), [agent, onEdit]);
  const handleDelete = useCallback(() => onDelete(agent.id), [agent.id, onDelete]);
  const handleShowDetail = useCallback(() => onShowDetail(agent), [agent, onShowDetail]);

  // info 调用权限标签文案
  const permissionLabel = agent.allowedCallers?.length
    ? agent.allowedCallers.join(', ')
    : '全部';

  return (
    <Card>
      <Info>
        <RobotOutlined style={{ fontSize: 24, color: Color.Primary }} />
        <Meta>
          <AgentName>{agent.name}</AgentName>
          <AgentId>{agent.id}</AgentId>
          <Desc>{agent.whenToCall}</Desc>
          <InfoRow>
            <span style={{ color: Color.TextSecondary, fontSize: FontSize.XSmall }}>
              工具：{agent.tools.length} 个
            </span>
            <Tag color="blue" style={{ fontSize: 11, lineHeight: '18px' }}>
              可调：{permissionLabel}
            </Tag>
          </InfoRow>
        </Meta>
      </Info>
      <Actions>
        <Button size="small" type="link" onClick={handleShowDetail}>详情</Button>
        <Button size="small" icon={<EditOutlined />} onClick={handleEdit}>编辑</Button>
        <Popconfirm title="确认删除？" onConfirm={handleDelete} okText="删除" cancelText="取消">
          <Button size="small" danger icon={<DeleteOutlined />}>删除</Button>
        </Popconfirm>
      </Actions>
    </Card>
  );
};
