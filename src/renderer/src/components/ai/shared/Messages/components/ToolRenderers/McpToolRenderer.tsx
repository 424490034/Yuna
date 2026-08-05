// info MCP 工具渲染器 - 参数表格 + Response 预览 + 自动展开/折叠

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
  ErrorResult,
  StatusIndicator,
} from './ToolRenderer.styles';

// info 尝试 JSON 美化结果文本
function tryPrettyJson(text: string): string {
  const trimmed = text.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      return JSON.stringify(JSON.parse(trimmed), null, 2);
    } catch {
      // info 非合法 JSON，返回原文
    }
  }
  return text;
}

// info MCP 工具渲染器组件
export const McpToolRenderer: React.FC<ToolRendererProps> = ({
  toolCall,
  toolResult,
  isStreaming,
}) => {
  // info 参数键值对
  const paramEntries = useMemo(() => {
    return Object.entries(toolCall.data.args || {});
  }, [toolCall.data.args]);

  // info 美化后的结果文本
  const prettyResult = useMemo(() => {
    if (!toolResult?.data.result) return null;
    return tryPrettyJson(toolResult.data.result);
  }, [toolResult?.data.result]);

  // info 是否为错误结果
  const isError = useMemo(() => {
    return Boolean(toolResult?.data.isError);
  }, [toolResult?.data.isError]);

  // info MCP 工具显示名（去掉 mcp_ 前缀）
  const displayName = useMemo(() => {
    return toolCall.data.toolName.startsWith('mcp_')
      ? toolCall.data.toolName.slice(4)
      : toolCall.data.toolName;
  }, [toolCall.data.toolName]);

  return (
    <RendererContainer>
      {/* 工具标题行 */}
      <ToolTitleRow>
        <StatusIndicator $isError={isError} />
        <span>MCP 工具: {displayName}</span>
        {isStreaming && <span>（执行中…）</span>}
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

      {/* 结果预览 */}
      {prettyResult !== null && (
        <ResultContainer>
          {isError ? (
            <ErrorResult>{prettyResult}</ErrorResult>
          ) : (
            <ResultPreview>{prettyResult}</ResultPreview>
          )}
        </ResultContainer>
      )}
    </RendererContainer>
  );
};
