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
        <Descriptions.Item label="禁用工具黑名单">
          {agent.disabledTools.length > 0 ? (
            agent.disabledTools.map((t) => <Tag key={t}>{t}</Tag>)
          ) : (
            <span style={{ color: '#999' }}>无限制</span>
          )}
        </Descriptions.Item>
        <Descriptions.Item label="MCP 工具列表">
          {agent.mcps?.length ? (
            agent.mcps.map((s) => <Tag key={s}>{s}</Tag>)
          ) : (
            <span style={{ color: '#999' }}>无</span>
          )}
        </Descriptions.Item>
        <Descriptions.Item label="可调用">
          <Tag color={agent.callableAsSubagent ? 'blue' : 'default'}>
            {agent.callableAsSubagent ? '是' : '否'}
          </Tag>
        </Descriptions.Item>
      </Descriptions>
    </Drawer>
  );
};

export default AgentDetailDrawer;
