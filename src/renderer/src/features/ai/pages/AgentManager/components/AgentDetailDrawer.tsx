// info 子智能体详情抽屉 — 只读查看所有配置字段
import React from 'react';
import { Descriptions, Tag } from 'antd';
import { RobotOutlined } from '@ant-design/icons';
import type { SubagentConfig } from '../../../../../../../main/utils/aiRuntime/agents/subagents/types';
import { Drawer } from '../../../../../../src/components/Drawer';

interface AgentDetailDrawerProps {
  agent: SubagentConfig | null;
  open: boolean;
  onClose: () => void;
}

export const AgentDetailDrawer: React.FC<AgentDetailDrawerProps> = ({
  agent,
  open,
  onClose,
}) => {
  if (!agent) return null;

  return (
    <Drawer
      title={
        <span>
          <RobotOutlined style={{ marginRight: 8 }} />
          {agent.name}
        </span>
      }
      open={open}
      onClose={onClose}
      width={480}
    >
      <Descriptions column={1} size="small" bordered>
        <Descriptions.Item label="标识">{agent.id}</Descriptions.Item>
        <Descriptions.Item label="来源">
          {agent.source === 'builtin' ? '预置' : '自定义'}
        </Descriptions.Item>
        <Descriptions.Item label="名称">{agent.name}</Descriptions.Item>
        <Descriptions.Item label="何时调用">
          {agent.whenToCall}
        </Descriptions.Item>
        <Descriptions.Item label="模型">
          {agent.modelRef || '继承主 Agent'}
        </Descriptions.Item>
        <Descriptions.Item label="工具白名单">
          {agent.tools.length > 0 ? (
            agent.tools.map((t) => <Tag key={t}>{t}</Tag>)
          ) : (
            <span style={{ color: '#999' }}>继承全部</span>
          )}
        </Descriptions.Item>
        <Descriptions.Item label="MCP 服务器">
          {agent.mcpServers?.length ? (
            agent.mcpServers.map((s) => <Tag key={s}>{s}</Tag>)
          ) : (
            <span style={{ color: '#999' }}>继承全部</span>
          )}
        </Descriptions.Item>
        <Descriptions.Item label="调用权限">
          {agent.allowedCallers?.length ? (
            agent.allowedCallers.map((c) => (
              <Tag key={c} color="blue">
                {c}
              </Tag>
            ))
          ) : (
            <Tag color="green">全部主 Agent</Tag>
          )}
        </Descriptions.Item>
      </Descriptions>
    </Drawer>
  );
};

export default AgentDetailDrawer;
