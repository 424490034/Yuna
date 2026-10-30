// info 预置子智能体卡片 — 查看详情 + 编辑
import React, { useCallback, useState } from 'react';
import styled from 'styled-components';
import { Button, Switch, Tag } from 'antd';
import { MessageOutlined } from '@ant-design/icons';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import type { SubagentConfig } from '../../../../../../../main/utils/aiRuntime/agents/subagents/types';
import { FloatingCard } from '../../../components/FloatingCard';

// info 内置卡片支持 yuna enabled 展示与启停
export type BuiltinAgentConfig = SubagentConfig & { enabled?: boolean };

// info 浮动卡片容器（行式布局）
const Card = styled(FloatingCard)`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 20px;
  border-radius: 12px;
  cursor: pointer;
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

// info 信息行
const InfoRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 4px;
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

// info 操作区
const Actions = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;
`;

// info 预置子智能体卡片 Props
interface BuiltinAgentCardProps {
  // info Agent 数据
  agent: BuiltinAgentConfig;
  // info 编辑回调
  onEdit: (agent: SubagentConfig) => void;
  // info 查看详情回调
  onShowDetail: (agent: SubagentConfig) => void;
  // info 聊天回调
  onChat: (agent: SubagentConfig) => void;
  // info 启停回调（缺省不展示开关）
  onToggleEnabled?: (agentId: string, enabled: boolean) => Promise<void>;
}

// info 预置子智能体卡片
export const BuiltinAgentCard: React.FC<BuiltinAgentCardProps> = ({
  agent,
  onEdit,
  onShowDetail,
  onChat,
  onToggleEnabled,
}) => {
  // info 启停请求进行中（Switch loading 与防重复）
  const [toggling, setToggling] = useState(false);
  // info 点击编辑
  const handleEdit = useCallback(() => onEdit(agent), [agent, onEdit]);
  // info 启停：请求期间 loading，结果由父级提示
  const handleToggle = useCallback(
    async (checked: boolean) => {
      if (!onToggleEnabled || toggling) {
        return;
      }
      setToggling(true);
      try {
        await onToggleEnabled(agent.id, checked);
      } finally {
        setToggling(false);
      }
    },
    [agent.id, onToggleEnabled, toggling],
  );
  // info 点击查看详情
  const handleShowDetail = useCallback(
    () => onShowDetail(agent),
    [agent, onShowDetail],
  );
  // info 点击聊天
  const handleChat = useCallback(
    () => onChat(agent),
    [agent, onChat],
  );

  return (
    <Card style={{ marginBottom: 12 }}>
      <Info>
        <Avatar>{agent.avatar || '🤖'}</Avatar>
        <Meta>
          <AgentName>{agent.name}</AgentName>
          <AgentId>{agent.id}</AgentId>
          <Desc title={agent.whenToCall}>{agent.whenToCall}</Desc>
          <InfoRow>
            {agent.callableAsSubagent && (
              <Tag color="blue" style={{ fontSize: 11, lineHeight: '18px' }}>
                子
              </Tag>
            )}
            {agent.enabled === false && (
              <Tag color="default" style={{ fontSize: 11, lineHeight: '18px' }}>
                已停用
              </Tag>
            )}
            <span
              style={{ color: Color.TextSecondary, fontSize: FontSize.XSmall }}
            >
              禁用工具：{agent.disabledTools.length} 个
            </span>
          </InfoRow>
        </Meta>
      </Info>
      <Actions>
        {onToggleEnabled && (
          <Switch
            size="small"
            checked={agent.enabled !== false}
            loading={toggling}
            onChange={handleToggle}
            checkedChildren="启用"
            unCheckedChildren="停用"
          />
        )}
        <Button size="small" type="primary" icon={<MessageOutlined />} onClick={handleChat}>
          聊天
        </Button>
        <Button size="small" type="link" onClick={handleShowDetail}>
          详情
        </Button>
        <Button size="small" onClick={handleEdit}>
          编辑
        </Button>
      </Actions>
    </Card>
  );
};
