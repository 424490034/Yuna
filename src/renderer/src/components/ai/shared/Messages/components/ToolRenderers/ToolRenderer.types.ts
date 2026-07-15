// info 工具渲染器共享类型定义

import type { ToolCallPart, ToolResultPart } from '../../../types/parts';

// info 工具渲染器 Props - 所有专属工具渲染器的统一入参
export interface ToolRendererProps {
  // info 工具调用 part
  toolCall: ToolCallPart;
  // info 工具结果 part（可选，流式时可能还没有结果）
  toolResult?: ToolResultPart;
  // info 是否正在流式输出
  isStreaming: boolean;
}

// info 工具状态类型 - ThoughtChain 支持的状态子集
export type ToolStatus = 'pending' | 'success' | 'error';
