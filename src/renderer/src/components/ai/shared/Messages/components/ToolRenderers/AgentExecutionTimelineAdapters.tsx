// info AgentExecutionTimeline 渲染器适配器
// info 将 AgentExecutionTimeline 下的专用渲染器适配为 ToolRendererProps 接口
// info 从而在 ToolBlockGroup 中消费这些更丰富的视觉渲染

import React from 'react';
import type { ToolRendererProps } from './ToolRenderer.types';
import { ReadToolRenderer } from '../AgentExecutionTimeline/ReadToolRenderer';
import { WriteToolRenderer } from '../AgentExecutionTimeline/WriteToolRenderer';
import { EditToolRenderer } from '../AgentExecutionTimeline/EditToolRenderer';
import { WebSearchToolRenderer } from '../AgentExecutionTimeline/WebSearchToolRenderer';
import { WebFetchToolRenderer } from '../AgentExecutionTimeline/WebFetchToolRenderer';
import { GrepToolRenderer } from '../AgentExecutionTimeline/GrepToolRenderer';

// info 创建适配器：将 ToolRendererProps（toolCall + toolResult + isStreaming）
// info 映射为各渲染器的 Props（args + result + isStreaming + isError）
function createAdapter(
  Component: React.FC<{
    args: Record<string, unknown>;
    result?: string;
    isStreaming?: boolean;
    isError?: boolean;
  }>,
): React.FC<ToolRendererProps> {
  const Adapter: React.FC<ToolRendererProps> = ({ toolCall, toolResult, isStreaming }) => (
    <Component
      args={toolCall.data.args || {}}
      result={toolResult?.data.result}
      isStreaming={isStreaming}
      isError={toolResult?.data.isError}
    />
  );
  Adapter.displayName = `Adapted${Component.displayName || Component.name || 'ToolRenderer'}`;
  return Adapter;
}

// info 导出适配后的渲染器
export const AdaptedReadToolRenderer = createAdapter(ReadToolRenderer);
export const AdaptedWriteToolRenderer = createAdapter(WriteToolRenderer);
export const AdaptedEditToolRenderer = createAdapter(EditToolRenderer);
export const AdaptedWebSearchToolRenderer = createAdapter(WebSearchToolRenderer);
export const AdaptedWebFetchToolRenderer = createAdapter(WebFetchToolRenderer);
export const AdaptedGrepToolRenderer = createAdapter(GrepToolRenderer);