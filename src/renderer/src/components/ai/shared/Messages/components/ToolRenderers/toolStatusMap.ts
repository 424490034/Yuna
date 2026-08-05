// info 工具状态颜色映射 - 映射工具状态到 ThoughtChain status

import type { ToolCallPart, ToolResultPart } from '../../../types/parts';
import { isToolResultPart } from '../../../types/parts';
import type { ToolStatus } from './ToolRenderer.types';

// info 获取工具状态 - 根据工具 part 类型和流式状态计算 ThoughtChain status
export function getToolStatus(
  part: ToolCallPart | ToolResultPart,
  isStreaming: boolean,
): ToolStatus {
  // info 工具结果 part：根据 isError 判断成功或错误（兼容新 data- 前缀与旧字符串）
  if (isToolResultPart(part)) {
    return part.data.isError ? 'error' : 'success';
  }

  // info 工具调用 part：流式中为 pending，非流式为 success
  if (isStreaming) {
    return 'pending';
  }

  return 'success';
}
