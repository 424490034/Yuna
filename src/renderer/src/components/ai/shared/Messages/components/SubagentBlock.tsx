// info SubagentBlock — 子智能体输出卡片组件
// info 解析 spawn_subagent 工具返回的 JSON（含 subagentPart 字段），渲染为可折叠卡片
import React, { useMemo } from 'react';
import styled from 'styled-components';
import { Think, ThoughtChain } from '@ant-design/x';
import type { ThoughtChainItemType } from '@ant-design/x';
import { RobotOutlined, CheckCircleFilled, CloseCircleFilled, LoadingOutlined } from '@ant-design/icons';
import { Color } from '../../../../../styles/Color';
import { SafeMarkdown } from '../Markdown/SafeMarkdown';
import { buildThoughtChainItemsFromParts } from '../utils/messageThoughtChain';
import type { YuanMessagePart, SubagentPart } from '../../types/parts';

// info 子智能体卡片容器
const Card = styled.div`
  border: 1px solid ${Color.BorderPrimary};
  border-radius: 8px;
  background: ${Color.BackgroundSecondary};
  margin: 8px 0;
  overflow: hidden;
`;

// info 卡片头部
const CardHeader = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  background: rgba(44, 104, 255, 0.06);
  border-bottom: 1px solid ${Color.BorderPrimary};
  font-size: 13px;
  font-weight: 600;
  color: ${Color.TextColor};
`;

// info 卡片体
const CardBody = styled.div`
  padding: 8px 12px;
`;

// info 任务描述
const TaskDesc = styled.div`
  font-size: 12px;
  color: ${Color.TextSecondary};
  padding: 6px 12px;
  border-bottom: 1px solid ${Color.BorderPrimary};
`;

// info 文本内容
const TextContent = styled.div`
  padding: 8px 0;
  font-size: 14px;
  color: ${Color.TextColor};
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
        return <StatusTag style={{ color: '#52c41a' }}><CheckCircleFilled /> 已完成</StatusTag>;
      case 'failed':
        return <StatusTag style={{ color: '#ff4d4f' }}><CloseCircleFilled /> 失败</StatusTag>;
      case 'running':
      default:
        return <StatusTag style={{ color: '#1890ff' }}><LoadingOutlined /> 运行中</StatusTag>;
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
        <RobotOutlined style={{ fontSize: 16, color: Color.Primary }} />
        <span>{agentName}</span>
        <span style={{ fontSize: 11, color: Color.TextSecondary, fontWeight: 400 }}>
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
              root: {
                background: Color.BackgroundSecondary,
                border: `1px solid ${Color.BorderPrimary}`,
                borderRadius: 6,
                padding: 8,
                fontSize: 12,
                color: Color.TextSecondary,
                maxWidth: '100%',
                overflow: 'auto',
              },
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
            <SafeMarkdown openLinksInNewTab className="x-markdown-dark">
              {textContent}
            </SafeMarkdown>
          </TextContent>
        )}
        {/* 错误信息 */}
        {status === 'failed' && error && (
          <TextContent style={{ color: '#ff4d4f' }}>错误：{error}</TextContent>
        )}
      </CardBody>
    </Card>
  );
};

export default SubagentBlock;
