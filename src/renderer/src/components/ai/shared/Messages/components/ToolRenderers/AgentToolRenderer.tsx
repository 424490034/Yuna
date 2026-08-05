// info Agent 工具渲染器 — 展示子智能体调用信息（名称、任务、状态、结果）
import React, { useMemo } from 'react';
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
  StatusIndicator,
} from './ToolRenderer.styles';

// info Agent 工具渲染器组件
export const AgentToolRenderer: React.FC<ToolRendererProps> = ({
  toolCall,
  toolResult,
  isStreaming,
}) => {
  // info 参数键值对
  const paramEntries = useMemo(() => {
    return Object.entries(toolCall.data.args || {});
  }, [toolCall.data.args]);

  // info Agent 名称
  const agentName = useMemo(() => {
    const args = toolCall.data.args || {};
    return (args.agentName as string) || (args.agent_name as string) || '';
  }, [toolCall.data.args]);

  // info Agent 任务
  const agentTask = useMemo(() => {
    const args = toolCall.data.args || {};
    return (args.task as string) || (args.task_description as string) || '';
  }, [toolCall.data.args]);

  // info 是否为错误
  const isError = useMemo(() => {
    return Boolean(toolResult?.data.isError);
  }, [toolResult?.data.isError]);

  // info 美化结果
  const prettyResult = useMemo(() => {
    if (!toolResult?.data.result) return null;
    const trimmed = toolResult.data.result.trim();
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        return JSON.stringify(JSON.parse(trimmed), null, 2);
      } catch {
        // info 非合法 JSON
      }
    }
    return toolResult.data.result;
  }, [toolResult?.data.result]);

  return (
    <RendererContainer>
      {/* 标题行 */}
      <ToolTitleRow>
        <StatusIndicator $isError={isError} />
        <span>Agent: {agentName || toolCall.data.toolName}</span>
        {isStreaming && <span>（执行中…）</span>}
      </ToolTitleRow>

      {/* 任务描述 */}
      {agentTask && (
        <ParamsTable>
          <tbody>
            <ParamsRow>
              <ParamKey>任务</ParamKey>
              <ParamValue>{agentTask}</ParamValue>
            </ParamsRow>
          </tbody>
        </ParamsTable>
      )}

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

      {/* 结果预览 */}
      {prettyResult !== null && (
        <ResultContainer>
          <ResultPreview>{prettyResult}</ResultPreview>
        </ResultContainer>
      )}
    </RendererContainer>
  );
};