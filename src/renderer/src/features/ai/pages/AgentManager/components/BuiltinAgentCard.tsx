// info 预置子智能体卡片 — 查看详情 + 启用/禁用 Switch
import React, { useCallback } from 'react';
import styled from 'styled-components';
import { Button, Switch } from 'antd';
import { RobotOutlined } from '@ant-design/icons';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import type { SubagentConfig } from '../../../../../../../main/utils/aiRuntime/agents/subagents/types';

const Card = styled.div<{ $disabled?: boolean }>`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 20px;
  border-radius: 12px;
  border: 1px solid ${Color.BorderColorTwo};
  background: rgba(255, 255, 255, 0.5);
  opacity: ${(props) => (props.$disabled ? 0.5 : 1)};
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
  enabled: boolean;
  onToggle: (agentId: string, enabled: boolean) => Promise<void>;
  onShowDetail: (agent: SubagentConfig) => void;
}

export const BuiltinAgentCard: React.FC<BuiltinAgentCardProps> = ({
  agent,
  enabled,
  onToggle,
  onShowDetail,
}) => {
  const handleToggle = useCallback(
    (checked: boolean) => {
      onToggle(agent.id, checked);
    },
    [agent.id, onToggle],
  );

  const handleShowDetail = useCallback(() => {
    onShowDetail(agent);
  }, [agent, onShowDetail]);

  return (
    <Card $disabled={!enabled}>
      <Info>
        <RobotOutlined style={{ fontSize: 24, color: Color.Primary }} />
        <Meta>
          <AgentName>{agent.name}</AgentName>
          <AgentId>{agent.id}</AgentId>
          <Desc title={agent.whenToCall}>{agent.whenToCall}</Desc>
        </Meta>
      </Info>
      <Actions>
        <span style={{ color: Color.TextSecondary, fontSize: FontSize.XSmall }}>
          工具：{agent.tools.length} 个
        </span>
        <Button size="small" type="link" onClick={handleShowDetail}>详情</Button>
        <Switch
          checked={enabled}
          onChange={handleToggle}
          checkedChildren="启用"
          unCheckedChildren="禁用"
        />
      </Actions>
    </Card>
  );
};
