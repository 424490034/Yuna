// info SubagentBlock — 子智能体输出卡片组件
// info 解析 spawn_subagent 工具返回的 JSON（含 subagentPart 字段），渲染为可折叠卡片
import React, { useMemo } from 'react';
import styled from 'styled-components';
// info 圆角设计 token
import { Radius } from '../../../../../styles/Radius';
import { Think, ThoughtChain } from '@ant-design/x';
import type { ThoughtChainItemType } from '@ant-design/x';
import { RobotOutlined, CheckCircleFilled, CloseCircleFilled, LoadingOutlined } from '@ant-design/icons';
import { SafeMarkdown } from '../Markdown/SafeMarkdown';
import { buildThoughtChainItemsFromParts } from '../utils/messageThoughtChain';
import type { YuanMessagePart, SubagentPart } from '../../types/parts';

// info 子智能体卡片容器
const Card = styled.div`
  border: 1px solid var(--border-color);
  border-radius: ${Radius.Large};
  background: var(--background-secondary);
  margin: 8px 0;
  overflow: hidden;
`;

// info 卡片头部
const CardHeader = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  background: var(--primary-light);
  border-bottom: 1px solid var(--border-color);
  font-size: 13px;
  font-weight: 600;
  color: var(--text-primary);
`;

// info 卡片体
const CardBody = styled.div`
  padding: 8px 12px;
`;

// info 任务描述
const TaskDesc = styled.div`
  font-size: 12px;
  color: var(--text-secondary);
  padding: 6px 12px;
  border-bottom: 1px solid var(--border-color);
`;

// info 文本内容
const TextContent = styled.div`
  padding: 8px 0;
  font-size: 14px;
  color: var(--text-primary);
  line-height: 1.6;
`;

// info 状态标签
const StatusTag = styled.span`
  font-size: 11px;
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 4px;
`;

// info Think 组件根样式常量（提取自内联 styles，使用设计 token 避免硬编码）
const thinkRootStyle: React.CSSProperties = {
  background: 'var(--background-secondary)',
  border: '1px solid var(--border-color)',
  borderRadius: Radius.Medium,
  padding: 8,
  fontSize: 12,
  color: 'var(--text-secondary)',
  maxWidth: '100%',
  overflow: 'auto',
};

// info SubagentBlock Props
export interface SubagentBlockProps {
  // info 子智能体数据（来自 tool-result JSON 解析）
  agentId: string;
  agentName: string;
  task: string;
  status: 'running' | 'completed' | 'failed';
  error?: string;
  // info 子智能体内部 parts（reasoning/tool-call/tool-result）
  parts: Record<string, unknown>[];
}

// info 解析 tool-result 中的 subagentPart JSON
// info 返回值 null 表示不包含子智能体数据
export function parseSubagentPart(resultStr: string): SubagentBlockProps | null {
  try {
    const parsed = JSON.parse(resultStr);
    if (parsed && parsed.subagentPart && parsed.subagentPart.agentId) {
      const sp = parsed.subagentPart;
      return {
        agentId: sp.agentId,
        agentName: sp.agentName || sp.agentId,
        task: sp.task || '',
        status: sp.status || 'completed',
        error: sp.error,
        parts: sp.parts || [],
      };
    }
    return null;
  } catch {
    return null;
  }
}

// info 从 YuanMessagePart 数组中提取子智能体数据（用于纯 SubagentPart 类型）
export function extractSubagentPart(parts: YuanMessagePart[]): SubagentPart | null {
  for (const p of parts) {
    if (p.type === 'subagent') {
      return p as SubagentPart;
    }
  }
  return null;
}

// info SubagentBlock 组件
export const SubagentBlock: React.FC<SubagentBlockProps> = ({
  agentId,
  agentName,
  task,
  status,
  error,
  parts,
}) => {
  // info 构建状态标记
  const statusEl = useMemo(() => {
    switch (status) {
      case 'completed':
        return <StatusTag style={{ color: 'var(--success)' }}><CheckCircleFilled /> 已完成</StatusTag>;
      case 'failed':
        return <StatusTag style={{ color: 'var(--error)' }}><CloseCircleFilled /> 失败</StatusTag>;
      case 'running':
      default:
        return <StatusTag style={{ color: 'var(--primary)' }}><LoadingOutlined /> 运行中</StatusTag>;
    }
  }, [status]);

  // info 将内部 parts 转为 YuanMessagePart 结构用于 ThoughtChain
  const internalParts = useMemo(() => {
    return parts as unknown as YuanMessagePart[];
  }, [parts]);

  const isStreaming = status === 'running';
  const thoughtChainItems = useMemo(
    () => buildThoughtChainItemsFromParts(internalParts, isStreaming),
    [internalParts, isStreaming],
  );

  // info 提取文本内容（非 reasoning 和 tool 的 part）
  const textContent = useMemo(() => {
    return internalParts
      .filter((p) => p.type === 'text')
      .map((p) => {
        const t = p as unknown as Record<string, unknown>;
        return String(t.text ?? '');
      })
      .join('\n\n');
  }, [internalParts]);

  return (
    <Card>
      <CardHeader>
        <RobotOutlined style={{ fontSize: 16, color: 'var(--primary)' }} />
        <span>{agentName}</span>
        <span style={{ fontSize: 11, color: 'var(--text-secondary)', fontWeight: 400 }}>
          {agentId}
        </span>
        {statusEl}
      </CardHeader>
      {task && <TaskDesc>任务：{task}</TaskDesc>}
      <CardBody>
        {/* 思考过程（ThoughtChain） */}
        {thoughtChainItems.length > 0 && (
          <Think
            title="思考过程"
            loading={isStreaming}
            blink={isStreaming}
            defaultExpanded={status === 'running'}
            styles={{
              root: thinkRootStyle,
            }}
          >
            <ThoughtChain
              items={thoughtChainItems as ThoughtChainItemType[]}
              line="dashed"
            />
          </Think>
        )}
        {/* 文本内容 */}
        {textContent && (
          <TextContent>
            <SafeMarkdown openLinksInNewTab>
              {textContent}
            </SafeMarkdown>
          </TextContent>
        )}
        {/* 错误信息 */}
        {status === 'failed' && error && (
          <TextContent style={{ color: 'var(--error)' }}>错误：{error}</TextContent>
        )}
      </CardBody>
    </Card>
  );
};

export default SubagentBlock;
