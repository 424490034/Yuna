// info AgentExecutionTimeline — 多子智能体并行执行时间线组件
// info 展示一组子智能体的执行状态，支持并行时间线视觉、流式更新和可折叠详情
import React, { useMemo } from 'react';
import styled from 'styled-components';
// info 设计 token
import { Radius } from '../../../../../styles/Radius';
// info 子智能体数据接口
import type { SubagentBlockProps } from './subagentShared';
// info 图标
import {
  RobotOutlined,
  CheckCircleFilled,
} from '@ant-design/icons';
// info 子组件
import { AgentTaskCard } from './AgentExecutionTimeline/AgentTaskCard';
import { AgentStatusPanel } from './AgentExecutionTimeline/AgentStatusPanel';

// ─── Props 类型 ───────────────────────────────────────────

/** AgentExecutionTimeline 组件 Props */
export interface AgentExecutionTimelineProps {
  /** 子智能体执行列表 */
  agents: SubagentBlockProps[];
  /** 是否显示汇总面板 */
  showStatusPanel?: boolean;
}

// ─── 样式组件 ─────────────────────────────────────────────

// info 时间线整体容器
const TimelineContainer = styled.div`
  border: 1px solid var(--border-color);
  border-radius: ${Radius.Large};
  background: var(--background-secondary);
  margin: 8px 0;
  overflow: hidden;
`;

// info 时间线头部
const TimelineHeader = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 14px;
  background: var(--primary-light);
  border-bottom: 1px solid var(--border-color);
  font-size: 13px;
  font-weight: 600;
  color: var(--text-primary);
`;

// info 时间线头部计数标签
const CountBadge = styled.span`
  margin-left: auto;
  font-size: 11px;
  font-weight: 400;
  color: var(--text-secondary);
  display: flex;
  align-items: center;
  gap: 4px;
`;

// info 时间线列表（纵向排列）
const TimelineList = styled.div`
  padding: 0;
`;

// info 空状态
const EmptyState = styled.div`
  padding: 24px 14px;
  text-align: center;
  font-size: 12px;
  color: var(--text-secondary);
`;

// ─── 主组件 ───────────────────────────────────────────────

/** AgentExecutionTimeline — 多子智能体并行执行时间线组件 */
export const AgentExecutionTimeline: React.FC<AgentExecutionTimelineProps> = ({
  agents,
  showStatusPanel = true,
}) => {
  // info 统计已完成/总数
  const { completedCount, totalCount } = useMemo(() => {
    const completed = agents.filter((a) => a.status === 'completed').length;
    return { completedCount: completed, totalCount: agents.length };
  }, [agents]);

  return (
    <TimelineContainer>
      {/* 头部：智能体执行摘要 */}
      <TimelineHeader>
        <RobotOutlined style={{ fontSize: 16, color: 'var(--primary)' }} />
        <span>子智能体执行</span>
        <CountBadge>
          <CheckCircleFilled style={{ color: 'var(--success)' }} />
          {completedCount}/{totalCount} 已完成
        </CountBadge>
      </TimelineHeader>

      {/* 时间线列表 */}
      {agents.length > 0 && (
        <TimelineList>
          {agents.map((agent) => (
            <AgentTaskCard
              key={agent.agentId}
              agentId={agent.agentId}
              agentName={agent.agentName}
              task={agent.task}
              status={agent.status}
              error={agent.error}
              parts={agent.parts}
            />
          ))}
        </TimelineList>
      )}

      {/* 汇总面板 */}
      {showStatusPanel && agents.length > 0 && (
        <AgentStatusPanel agents={agents} />
      )}

      {/* 空状态 */}
      {agents.length === 0 && (
        <EmptyState>暂无子智能体执行记录</EmptyState>
      )}
    </TimelineContainer>
  );
};

export default AgentExecutionTimeline;

// info 子渲染器 re-export（便于外部按需导入）
// info 基础数据类渲染器
export { TextRenderer } from './AgentExecutionTimeline/TextRenderer';
export { ToolCallRenderer } from './AgentExecutionTimeline/ToolCallRenderer';
export { ToolResultRenderer } from './AgentExecutionTimeline/ToolResultRenderer';
export { ErrorRenderer } from './AgentExecutionTimeline/ErrorRenderer';
export { SearchQueryRenderer } from './AgentExecutionTimeline/SearchQueryRenderer';
export { SearchResultRenderer } from './AgentExecutionTimeline/SearchResultRenderer';
export { FileRenderer } from './AgentExecutionTimeline/FileRenderer';
export { ImageRenderer } from './AgentExecutionTimeline/ImageRenderer';
// info 辅助组件
export { AgentToolDisclosure } from './AgentExecutionTimeline/AgentToolDisclosure';
export { AgentToolCallCard } from './AgentExecutionTimeline/AgentToolCallCard';
export { TerminalOutput } from './AgentExecutionTimeline/TerminalOutput';
export { AgentFileDiffView } from './AgentExecutionTimeline/AgentFileDiffView';
// info 任务卡片
export { AgentTaskCard } from './AgentExecutionTimeline/AgentTaskCard';
// info 汇总面板
export { AgentStatusPanel } from './AgentExecutionTimeline/AgentStatusPanel';
// info 核心工具渲染器
export { AgentToolRenderer } from './AgentExecutionTimeline/AgentToolRenderer';
export { ReportArtifactsRenderer } from './AgentExecutionTimeline/ReportArtifactsRenderer';
export { ReadToolRenderer } from './AgentExecutionTimeline/ReadToolRenderer';
export { WriteToolRenderer } from './AgentExecutionTimeline/WriteToolRenderer';
export { EditToolRenderer } from './AgentExecutionTimeline/EditToolRenderer';
// info 搜索工具渲染器
export { WebSearchToolRenderer } from './AgentExecutionTimeline/WebSearchToolRenderer';
export { WebFetchToolRenderer } from './AgentExecutionTimeline/WebFetchToolRenderer';
export { GrepToolRenderer } from './AgentExecutionTimeline/GrepToolRenderer';