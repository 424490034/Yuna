// info 任务工具渲染器 - 统一处理 TaskCreate/TaskGet/TaskList/TaskOutput/TaskStop/TaskUpdate

import React, { useMemo } from 'react';
import {
  PlusCircleOutlined,
  InfoCircleOutlined,
  UnorderedListOutlined,
  CodeOutlined,
  StopOutlined,
  SyncOutlined,
} from '@ant-design/icons';
import type { ToolRendererProps } from './ToolRenderer.types';
import {
  RendererContainer,
  ToolTitleRow,
  ParamsTable,
  ParamsRow,
  ParamKey,
  ParamValue,
  ResultContainer,
  ResultPreview,
  ErrorResult,
  StatusIndicator,
} from './ToolRenderer.styles';
import styled from 'styled-components';
import { FontSize } from '../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../styles/FontWeight';

// info 任务状态标签
const TaskStatusTag = styled.span<{ $status?: string }>`
  display: inline-block;
  padding: 2px 8px;
  border-radius: 4px;
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.Medium};
  background: ${(props) => {
    switch (props.$status) {
      case 'running':
        return 'var(--primary)';
      case 'completed':
      case 'success':
        return 'var(--success)';
      case 'failed':
      case 'error':
        return 'var(--error)';
      default:
        return 'var(--background-secondary)';
    }
  }};
  color: ${(props) => {
    switch (props.$status) {
      case 'running':
      case 'completed':
      case 'success':
      case 'failed':
      case 'error':
        return 'var(--text-on-primary)';
      default:
        return 'var(--text-primary)';
    }
  }};
`;

// info 任务操作图标映射
function getTaskIcon(toolName: string): React.ReactNode {
  switch (toolName) {
    case 'task_create':
      return <PlusCircleOutlined />;
    case 'task_get':
      return <InfoCircleOutlined />;
    case 'task_list':
      return <UnorderedListOutlined />;
    case 'task_output':
      return <CodeOutlined />;
    case 'task_stop':
      return <StopOutlined />;
    case 'task_update':
      return <SyncOutlined />;
    default:
      return <InfoCircleOutlined />;
  }
}

// info 任务操作中文描述
function getTaskActionLabel(toolName: string): string {
  switch (toolName) {
    case 'task_create':
      return '创建任务';
    case 'task_get':
      return '获取任务';
    case 'task_list':
      return '列出任务';
    case 'task_output':
      return '任务输出';
    case 'task_stop':
      return '停止任务';
    case 'task_update':
      return '更新任务';
    default:
      return '任务操作';
  }
}

// info 解析任务列表（从 task_list 结果）
function parseTaskList(result: string): string[] {
  try {
    const parsed = JSON.parse(result);
    if (Array.isArray(parsed)) {
      return parsed.map((item: unknown) => {
        if (typeof item === 'string') return item;
        if (typeof item === 'object' && item !== null) {
          return (item as Record<string, unknown>).name as string || String(item);
        }
        return String(item);
      });
    }
  } catch {
    // info 非合法 JSON，按行分割
    const lines = result.split('\n').map((l) => l.trim()).filter(Boolean);
    if (lines.length > 0) return lines;
  }
  return [];
}

// info 任务渲染器组件
export const TaskToolRenderer: React.FC<ToolRendererProps> = ({
  toolCall,
  toolResult,
  isStreaming,
}) => {
  // info 工具名（小写）
  const toolName = useMemo(() => {
    return toolCall.data.toolName.toLowerCase();
  }, [toolCall.data.toolName]);

  // info 参数键值对
  const paramEntries = useMemo(() => {
    return Object.entries(toolCall.data.args || {});
  }, [toolCall.data.args]);

  // info 是否为错误
  const isError = useMemo(() => {
    return Boolean(toolResult?.data.isError);
  }, [toolResult?.data.isError]);

  // info 任务列表（仅 task_list）
  const taskList = useMemo(() => {
    if (toolName !== 'task_list' || !toolResult?.data.result) return [];
    return parseTaskList(toolResult.data.result);
  }, [toolName, toolResult?.data.result]);

  // info 任务详情标题
  const taskTitle = useMemo(() => {
    const args = toolCall.data.args || {};
    return (args.name as string) || (args.taskId as string) || (args.task_id as string) || '';
  }, [toolCall.data.args]);

  // info 任务状态
  const taskStatus = useMemo(() => {
    const args = toolCall.data.args || {};
    return (args.status as string) || '';
  }, [toolCall.data.args]);

  return (
    <RendererContainer>
      {/* 标题行 */}
      <ToolTitleRow>
        {getTaskIcon(toolName)}
        <span>{getTaskActionLabel(toolName)}</span>
        {taskTitle && <span>: {taskTitle}</span>}
        {taskStatus && <TaskStatusTag $status={taskStatus}>{taskStatus}</TaskStatusTag>}
        <StatusIndicator $isError={isError} />
        {isStreaming && <span>执行中…</span>}
      </ToolTitleRow>

      {/* 参数表格 */}
      {paramEntries.length > 0 && (
        <ParamsTable>
          <tbody>
            {paramEntries.map(([key, value]) => (
              <ParamsRow key={key}>
                <ParamKey>{key}</ParamKey>
                <ParamValue>
                  {typeof value === 'string' ? value : JSON.stringify(value)}
                </ParamValue>
              </ParamsRow>
            ))}
          </tbody>
        </ParamsTable>
      )}

      {/* 任务列表渲染 */}
      {taskList.length > 0 && (
        <ResultContainer>
          <ResultPreview>{taskList.join('\n')}</ResultPreview>
        </ResultContainer>
      )}

      {/* 结果预览 */}
      {toolResult?.data.result && taskList.length === 0 && (
        <ResultContainer>
          {isError ? (
            <ErrorResult>{toolResult.data.result}</ErrorResult>
          ) : (
            <ResultPreview>
              {toolResult.data.result.length > 500
                ? toolResult.data.result.slice(0, 500) + '\n…（内容过长已截断）'
                : toolResult.data.result}
            </ResultPreview>
          )}
        </ResultContainer>
      )}
    </RendererContainer>
  );
};