// info AgentTaskCard — 单个子智能体任务卡片
// info 包装每个子智能体任务，包含状态指示器、任务描述、可折叠详情（思考链 + 工具调用 + 产出物）
import React, { useMemo, useState, useCallback } from 'react';
import styled from 'styled-components';
import { RobotOutlined, CheckCircleFilled, CloseCircleFilled, LoadingOutlined, DownOutlined } from '@ant-design/icons';
// info 设计 token
import { Radius } from '../../../../../../styles/Radius';
import { FontSize } from '../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../styles/FontWeight';
import { FontFamily } from '../../../../../../styles/FontFamily';
// info @ant-design/x 组件
import { Think, ThoughtChain } from '@ant-design/x';
import type { ThoughtChainItemType } from '@ant-design/x';
// info 思考链构建工具
import { buildThoughtChainItemsFromParts } from '../../utils/messageThoughtChain';
// info 子渲染器
import { TextRenderer } from './TextRenderer';
import { ErrorRenderer } from './ErrorRenderer';
import { AgentToolDisclosure } from './AgentToolDisclosure';
import type { YuanMessagePart } from '../../../types/parts';

// ─── 类型定义 ─────────────────────────────────────────────

/** AgentTaskCard Props */
export interface AgentTaskCardProps {
  /** 子智能体 ID */
  agentId: string;
  /** 子智能体名称 */
  agentName: string;
  /** 任务描述 */
  task?: string;
  /** 执行状态 */
  status: 'running' | 'completed' | 'failed';
  /** 错误信息 */
  error?: string;
  /** 子智能体内部 parts（reasoning/tool-call/tool-result/text） */
  parts: Record<string, unknown>[];
}

// ─── 样式组件 ─────────────────────────────────────────────

// info 卡片容器
const CardContainer = styled.div`
  display: flex;
  gap: 0;
  position: relative;
  padding: 0;

  /* 非最后一项时显示连接线 */
  &:not(:last-child)::before {
    content: '';
    position: absolute;
    left: 24px;
    top: 40px;
    bottom: 0;
    width: 2px;
    background: var(--border-color);
  }
`;

// info 时间线圆点列
const DotColumn = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  width: 48px;
  flex-shrink: 0;
  padding-top: 14px;
`;

// info 状态圆点
const StatusDot = styled.div<{ $status: 'running' | 'completed' | 'failed' }>`
  width: 24px;
  height: 24px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 14px;
  background: ${({ $status }) =>
    $status === 'completed'
      ? 'color-mix(in srgb, var(--success) 12.5%, transparent)'
      : $status === 'failed'
        ? 'color-mix(in srgb, var(--error) 12.5%, transparent)'
        : 'color-mix(in srgb, var(--primary) 8%, transparent)'};
  color: ${({ $status }) =>
    $status === 'completed'
      ? 'var(--success)'
      : $status === 'failed'
        ? 'var(--error)'
        : 'var(--primary)'};
  z-index: 1;
`;

// info 内容区域
const ContentArea = styled.div`
  flex: 1;
  min-width: 0;
  padding: 10px 14px 10px 6px;
  border-bottom: 1px solid var(--border-color);

  ${CardContainer}:last-child & {
    border-bottom: none;
  }
`;

// info 头部信息行
const CardHeader = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
`;

// info 智能体名称
const AgentName = styled.span`
  font-size: 13px;
  font-weight: ${FontWeight.SemiBold};
  color: var(--text-primary);
`;

// info 智能体 ID
const AgentIdLabel = styled.span`
  font-size: 11px;
  color: var(--text-secondary);
  font-weight: ${FontWeight.Regular};
`;

// info 状态标签
const StatusLabel = styled.span<{ $status: 'running' | 'completed' | 'failed' }>`
  margin-left: auto;
  font-size: 11px;
  display: flex;
  align-items: center;
  gap: 3px;
  color: ${({ $status }) =>
    $status === 'completed'
      ? 'var(--success)'
      : $status === 'failed'
        ? 'var(--error)'
        : 'var(--primary)'};
`;

// info 任务描述
const TaskDesc = styled.div`
  font-size: 12px;
  color: var(--text-secondary);
  line-height: 1.5;
  margin-bottom: 6px;
  margin-top: 4px;
  padding: 4px 8px;
  background: var(--background-secondary);
  border-radius: ${Radius.Small};
  border: 1px solid var(--border-color);
`;

// info 展开/折叠按钮
const ExpandToggle = styled.button<{ $expanded: boolean }>`
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  color: var(--primary);
  background: none;
  border: none;
  cursor: pointer;
  padding: 2px 0;
  margin-top: 4px;

  &:hover {
    opacity: 0.8;
  }

  svg {
    transition: transform 0.2s ease;
    transform: ${({ $expanded }) => ($expanded ? 'rotate(180deg)' : 'rotate(0deg)')};
    font-size: 10px;
  }
`;

// info 可折叠详情区域
const DetailSection = styled.div<{ $expanded: boolean }>`
  overflow: hidden;
  max-height: ${({ $expanded }) => ($expanded ? '2000px' : '0')};
  opacity: ${({ $expanded }) => ($expanded ? '1' : '0')};
  transition: max-height 0.3s ease, opacity 0.2s ease, margin 0.2s ease;
  margin-top: ${({ $expanded }) => ($expanded ? '6px' : '0')};
`;

// info 文本内容容器
const TextContent = styled.div`
  padding: 8px 0;
  font-size: 14px;
  color: var(--text-primary);
  line-height: 1.6;
`;

// info 错误信息容器
const ErrorContent = styled.div`
  padding: 8px 10px;
  font-size: 12px;
  color: var(--error);
  background: color-mix(in srgb, var(--error) 10%, transparent);
  border-radius: ${Radius.Medium};
  margin-top: 6px;
  line-height: 1.5;
`;

// info 工具调用列表容器
const ToolCallListContainer = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 8px 0;
`;

// info 工具调用列表标题
const ToolCallListTitle = styled.div`
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.Medium};
  color: var(--text-secondary);
  margin-bottom: 4px;
`;

// info Think 组件根样式常量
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

// info 提取文本内容（非 reasoning 和 tool 的 part）
function extractTextContent(parts: Record<string, unknown>[]): string {
  return parts
    .filter((p) => p.type === 'text')
    .map((p) => {
      const t = p as Record<string, unknown>;
      return String(t.text ?? '');
    })
    .join('\n\n');
}

// info 提取工具调用 parts
function extractToolCallParts(parts: Record<string, unknown>[]): Record<string, unknown>[] {
  return parts.filter((p) => p.type === 'tool-call');
}

// info 提取工具结果 parts
function extractToolResultParts(parts: Record<string, unknown>[]): Record<string, unknown>[] {
  return parts.filter((p) => p.type === 'tool-result');
}

// ─── 组件 ─────────────────────────────────────────────────

/** AgentTaskCard — 单个子智能体任务卡片 */
const AgentTaskCardComponent: React.FC<AgentTaskCardProps> = ({
  agentId,
  agentName,
  task,
  status,
  error,
  parts,
}) => {
  // info 是否展开详情（运行中默认展开，已完成/失败默认折叠）
  const [expanded, setExpanded] = useState(status === 'running');

  // info 切换展开状态
  const handleToggle = useCallback(() => {
    setExpanded((prev) => !prev);
  }, []);

  // info 获取状态图标
  const statusIcon = useMemo(() => {
    switch (status) {
      case 'completed':
        return <CheckCircleFilled />;
      case 'failed':
        return <CloseCircleFilled />;
      case 'running':
      default:
        return <LoadingOutlined />;
    }
  }, [status]);

  // info 获取状态文字
  const statusText = useMemo(() => {
    switch (status) {
      case 'completed':
        return '已完成';
      case 'failed':
        return '失败';
      case 'running':
      default:
        return '运行中';
    }
  }, [status]);

  // info 将内部 parts 转为 YuanMessagePart 结构用于 ThoughtChain
  const internalParts = useMemo(
    () => parts as unknown as YuanMessagePart[],
    [parts],
  );

  const isStreaming = status === 'running';

  // info 构建 ThoughtChain 节点列表
  const thoughtChainItems = useMemo(
    () => buildThoughtChainItemsFromParts(internalParts, isStreaming),
    [internalParts, isStreaming],
  );

  // info 提取文本内容
  const textContent = useMemo(() => extractTextContent(parts), [parts]);

  // info 提取工具调用和结果
  const toolCallParts = useMemo(() => extractToolCallParts(parts), [parts]);
  const toolResultParts = useMemo(() => extractToolResultParts(parts), [parts]);

  // info 是否有详情内容可展示
  const hasDetail =
    thoughtChainItems.length > 0 || !!textContent || status === 'failed' || toolCallParts.length > 0;

  // info 简单工具调用渲染（内联显示）
  const renderToolCallItem = useCallback((part: Record<string, unknown>, index: number) => {
    const toolName = String(part.toolName ?? 'unknown');
    const args = (part.args as Record<string, unknown>) ?? {};
    const argStr = Object.entries(args)
      .filter(([, v]) => v !== undefined && v !== null)
      .map(([k, v]) => `${k}=${String(v).slice(0, 100)}`)
      .join(', ');

    return (
      <AgentToolDisclosure
        key={`tool-call-${index}`}
        title={`${toolName}(${argStr})`}
        defaultOpen={isStreaming}
      >
        <pre style={{ margin: 0, fontSize: '11px', fontFamily: FontFamily.Mono, color: 'var(--text-secondary)' }}>
          {JSON.stringify(args, null, 2)}
        </pre>
      </AgentToolDisclosure>
    );
  }, [isStreaming]);

  // info 简单工具结果渲染
  const renderToolResultItem = useCallback((part: Record<string, unknown>, index: number) => {
    const toolName = String(part.toolName ?? 'unknown');
    const result = String(part.result ?? '');
    const isError = Boolean(part.isError);

    return (
      <AgentToolDisclosure
        key={`tool-result-${index}`}
        title={`${toolName} → ${isError ? '失败' : '成功'}`}
        defaultOpen={false}
      >
        <pre style={{
          margin: 0,
          fontSize: '11px',
          fontFamily: FontFamily.Mono,
          color: isError ? 'var(--error)' : 'var(--text-secondary)',
          whiteSpace: 'pre-wrap',
          wordBreak: 'break-all',
          maxHeight: 200,
          overflow: 'auto',
        }}>
          {result.length > 500 ? result.slice(0, 500) + '\n...（内容过长已截断）' : result}
        </pre>
      </AgentToolDisclosure>
    );
  }, []);

  return (
    <CardContainer>
      {/* 时间线圆点 */}
      <DotColumn>
        <StatusDot $status={status}>
          <RobotOutlined style={{ fontSize: 12 }} />
        </StatusDot>
      </DotColumn>

      {/* 内容区域 */}
      <ContentArea>
        {/* 头部 */}
        <CardHeader>
          <AgentName>{agentName}</AgentName>
          <AgentIdLabel>{agentId}</AgentIdLabel>
          <StatusLabel $status={status}>
            {statusIcon}
            {statusText}
          </StatusLabel>
        </CardHeader>

        {/* 任务描述 */}
        {task && <TaskDesc>{task}</TaskDesc>}

        {/* 展开/折叠按钮 */}
        {hasDetail && (
          <ExpandToggle $expanded={expanded} onClick={handleToggle}>
            <DownOutlined />
            {expanded ? '收起详情' : '展开详情'}
          </ExpandToggle>
        )}

        {/* 可折叠详情区域 */}
        {hasDetail && (
          <DetailSection $expanded={expanded}>
            {/* 思考过程（ThoughtChain） */}
            {thoughtChainItems.length > 0 && (
              <Think
                title="思考过程"
                loading={isStreaming}
                blink={isStreaming}
                defaultExpanded={status === 'running'}
                styles={{ root: thinkRootStyle }}
              >
                <ThoughtChain
                  items={thoughtChainItems as ThoughtChainItemType[]}
                  line="dashed"
                />
              </Think>
            )}

            {/* 工具调用列表 */}
            {toolCallParts.length > 0 && (
              <ToolCallListContainer>
                <ToolCallListTitle>工具调用 ({toolCallParts.length})</ToolCallListTitle>
                {toolCallParts.map((part, index) => renderToolCallItem(part, index))}
              </ToolCallListContainer>
            )}

            {/* 工具结果列表 */}
            {toolResultParts.length > 0 && (
              <ToolCallListContainer>
                <ToolCallListTitle>工具结果 ({toolResultParts.length})</ToolCallListTitle>
                {toolResultParts.map((part, index) => renderToolResultItem(part, index))}
              </ToolCallListContainer>
            )}

            {/* 文本内容 */}
            {textContent && (
              <TextContent>
                <TextRenderer text={textContent} isStreaming={isStreaming} />
              </TextContent>
            )}

            {/* 错误信息 */}
            {status === 'failed' && error && (
              <ErrorContent>
                <ErrorRenderer message={error} />
              </ErrorContent>
            )}
          </DetailSection>
        )}
      </ContentArea>
    </CardContainer>
  );
};

AgentTaskCardComponent.displayName = 'AgentTaskCard';

export const AgentTaskCard = React.memo(AgentTaskCardComponent);

export default AgentTaskCard;