// info 自定义子智能体卡片 — 编辑/删除 + 调用权限标签
import React, { useCallback, useState } from 'react';
import styled from 'styled-components';
import { Button, Popconfirm, Tag } from 'antd';
import { EditOutlined, DeleteOutlined, MessageOutlined } from '@ant-design/icons';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import type { SubagentConfig } from '../../../../../../../main/utils/aiRuntime/agents/subagents/types';
import { FloatingCard } from '../../../components/FloatingCard';
import { getAiWindowContainer } from '../../../../../utils/windowContainer';

// info 浮动卡片容器（行式布局）
const Card = styled(FloatingCard)`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 20px;
  border-radius: 12px;
  cursor: pointer;
  margin-bottom: 12px;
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
`;

// info 操作区
const Actions = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

// info 自定义子智能体卡片 Props
interface CustomAgentCardProps {
  // info Agent 数据
  agent: SubagentConfig;
  // info 编辑回调
  onEdit: (agent: SubagentConfig) => void;
  // info 删除回调
  onDelete: (agentId: string) => Promise<void>;
  // info 查看详情回调
  onShowDetail: (agent: SubagentConfig) => void;
  // info 聊天回调
  onChat: (agent: SubagentConfig) => void;
}

// info 自定义子智能体卡片
export const CustomAgentCard: React.FC<CustomAgentCardProps> = ({
  agent,
  onEdit,
  onDelete,
  onShowDetail,
  onChat,
}) => {
  // info 删除请求进行中（确认按钮 loading 与防重复）
  const [deleting, setDeleting] = useState(false);

  // info 点击编辑
  const handleEdit = useCallback(() => onEdit(agent), [agent, onEdit]);
  // info 点击删除：请求期间保持 loading，失败由父级提示
  const handleDelete = useCallback(async () => {
    if (deleting) {
      return;
    }
    setDeleting(true);
    try {
      await onDelete(agent.id);
    } catch {
      // info 错误提示由父级统一展示，此处仅恢复按钮
    } finally {
      setDeleting(false);
    }
  }, [agent.id, deleting, onDelete]);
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
          <Desc>{agent.whenToCall}</Desc>
          <InfoRow>
            <span
              style={{ color: Color.TextSecondary, fontSize: FontSize.XSmall }}
            >
              禁用工具：{agent.disabledTools.length} 个
            </span>
            {agent.callableAsSubagent && (
              <Tag color="blue" style={{ fontSize: 11, lineHeight: '18px' }}>
                子
              </Tag>
            )}
            {agent.apiCallable && (
              <Tag color="green" style={{ fontSize: 11, lineHeight: '18px' }}>
                API
              </Tag>
            )}
          </InfoRow>
        </Meta>
      </Info>
      <Actions>
        <Button size="small" type="primary" icon={<MessageOutlined />} onClick={handleChat}>
          聊天
        </Button>
        <Button size="small" type="link" onClick={handleShowDetail}>
          详情
        </Button>
        <Button size="small" icon={<EditOutlined />} onClick={handleEdit}>
          编辑
        </Button>
        <Popconfirm
          title="确认删除？"
          onConfirm={handleDelete}
          okText="删除"
          cancelText="取消"
          okButtonProps={{ loading: deleting }}
          disabled={deleting}
          getPopupContainer={getAiWindowContainer}
        >
          <Button size="small" danger icon={<DeleteOutlined />} loading={deleting}>
            删除
          </Button>
        </Popconfirm>
      </Actions>
    </Card>
  );
};
