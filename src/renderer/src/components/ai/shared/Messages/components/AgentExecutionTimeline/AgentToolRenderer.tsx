// info AgentToolRenderer — 智能体工具调用渲染器
// info 渲染 spawn_subagent 等智能体操作工具，展示子智能体生成、执行状态和结果
import React, { useMemo, useState, useCallback } from 'react';
import styled from 'styled-components';
import { RobotOutlined, LoadingOutlined, CheckCircleFilled, CloseCircleFilled, DownOutlined, RightOutlined } from '@ant-design/icons';
// info 设计 token
import { Radius } from '../../../../../../styles/Radius';
import { FontSize } from '../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../styles/FontWeight';
import { FontFamily } from '../../../../../../styles/FontFamily';

// ─── 类型定义 ─────────────────────────────────────────────

/** AgentToolRenderer Props */
export interface AgentToolRendererProps {
  /** 工具名称 */
  toolName: string;
  /** 工具参数 */
  args: Record<string, unknown>;
  /** 工具执行结果 */
  result?: string;
  /** 是否正在流式输出 */
  isStreaming?: boolean;
  /** 是否为错误结果 */
  isError?: boolean;
}

// ─── 样式组件 ─────────────────────────────────────────────

// info 渲染器容器
const Container = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 0;
`;

// info 头部行
const HeaderRow = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
`;

// info 智能体徽标
const AgentBadge = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  background: var(--primary);
  color: #fff;
  border-radius: ${Radius.Full};
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.Medium};
`;

// info 目标智能体名称
const TargetAgent = styled.span`
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
  color: var(--text-primary);
`;

// info 展开/折叠按钮
const ToggleButton = styled.button`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  background: transparent;
  border: none;
  color: var(--text-secondary);
  cursor: pointer;
  font-size: ${FontSize.XSmall};
  padding: 2px 4px;

  &:hover {
    color: var(--primary);
  }
`;

// info 详情区域
const DetailArea = styled.div`
  margin-left: 20px;
  padding: 8px;
  background: var(--background-secondary);
  border-radius: ${Radius.Medium};
  border: 1px solid var(--border-color);
  font-size: ${FontSize.XSmall};
  font-family: ${FontFamily.Mono};
  color: var(--text-secondary);
  white-space: pre-wrap;
  word-break: break-all;
  max-height: 300px;
  overflow-y: auto;
  line-height: 1.5;
`;

// info 结果预览
const ResultPreview = styled.div`
  margin-left: 20px;
  padding: 6px 8px;
  background: var(--background-secondary);
  border-radius: ${Radius.Medium};
  border: 1px solid var(--border-color);
  font-size: ${FontSize.XSmall};
  color: var(--text-primary);
  white-space: pre-wrap;
  word-break: break-all;
  max-height: 150px;
  overflow-y: auto;
  line-height: 1.5;
`;

// ─── 组件 ─────────────────────────────────────────────────

/** AgentToolRenderer — 智能体工具调用渲染器 */
const AgentToolRendererComponent: React.FC<AgentToolRendererProps> = ({
  toolName,
  args,
  result,
  isStreaming,
  isError,
}) => {
  // info 详情展开状态
  const [expanded, setExpanded] = useState(false);
  const handleToggle = useCallback(() => setExpanded((prev) => !prev), []);

  // info 提取目标智能体名称
  const targetAgent = useMemo(() => {
    return (args.agentName as string) || (args.name as string) || (args.agentId as string) || '';
  }, [args]);

  // info 提取任务描述
  const taskDesc = useMemo(() => {
    return (args.task as string) || (args.query as string) || '';
  }, [args]);

  // info 参数详细信息
  const detailEntries = useMemo(() => {
    return Object.entries(args).filter(
      ([k, v]) => k !== 'agentName' && k !== 'name' && k !== 'agentId' && k !== 'task' && v !== undefined && v !== null,
    );
  }, [args]);

  return (
    <Container>
      {/* 头部行 */}
      <HeaderRow>
        <AgentBadge>
          <RobotOutlined style={{ fontSize: 10 }} />
          {toolName}
        </AgentBadge>
        {targetAgent && <TargetAgent>→ {targetAgent}</TargetAgent>}
        {isStreaming && <LoadingOutlined style={{ color: 'var(--primary)', fontSize: 12 }} />}
        {!isStreaming && result && (
          isError
            ? <CloseCircleFilled style={{ color: 'var(--error)', fontSize: 12 }} />
            : <CheckCircleFilled style={{ color: 'var(--success)', fontSize: 12 }} />
        )}
        {detailEntries.length > 0 && (
          <ToggleButton onClick={handleToggle}>
            {expanded ? <DownOutlined /> : <RightOutlined />}
            参数
          </ToggleButton>
        )}
      </HeaderRow>

      {/* 任务描述 */}
      {taskDesc && (
        <div style={{ fontSize: FontSize.XSmall, color: 'var(--text-secondary)', marginLeft: 4 }}>
          {taskDesc}
        </div>
      )}

      {/* 展开的参数详情 */}
      {expanded && detailEntries.length > 0 && (
        <DetailArea>
          {detailEntries.map(([key, value]) => (
            <div key={key}>
              <span style={{ color: 'var(--primary)' }}>{key}: </span>
              <span>{typeof value === 'string' ? value : JSON.stringify(value)}</span>
            </div>
          ))}
        </DetailArea>
      )}

      {/* 结果预览 */}
      {result && !isStreaming && (
        <ResultPreview>
          {result.length > 300 ? result.slice(0, 300) + '\n...（内容过长已截断）' : result}
        </ResultPreview>
      )}
    </Container>
  );
};

AgentToolRendererComponent.displayName = 'AgentToolRenderer';

export const AgentToolRenderer = React.memo(AgentToolRendererComponent);

export default AgentToolRenderer;