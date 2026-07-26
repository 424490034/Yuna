// info UIMessageChunk -> ChatChunk 转换工具
// info 将 AI SDK 的 UIMessageChunk 转换为 yuan-platform 内部 ChatChunk 类型
// info 供 AgentChatContextProvider 和 AgentSessionRuntimeService 共享

import type { UIMessageChunk } from 'ai';
import type { ChatChunk } from './types';

// info 将 AI SDK UIMessageChunk 转换为 yuan-platform ChatChunk
// info 处理常见类型：text-delta / reasoning-delta / tool 相关
// info 返回 null 表示该 chunk 类型暂不支持转换（调用方应跳过广播）
export function convertUIMessageChunkToChatChunk(
  chunk: UIMessageChunk,
): ChatChunk | null {
  const chunkType = chunk.type as string;
  switch (chunkType) {
    case 'text-delta': {
      // info 文本增量
      const delta = (chunk as { delta?: string }).delta ?? '';
      return { type: 'text-delta', content: delta };
    }
    case 'reasoning-delta': {
      // info 推理增量
      const delta = (chunk as { delta?: string }).delta ?? '';
      return { type: 'think', content: delta };
    }
    case 'tool-input-available': {
      // info 工具调用参数就绪
      const toolName = (chunk as { toolName?: string }).toolName ?? 'unknown';
      const input = (chunk as { input?: unknown }).input ?? {};
      return {
        type: 'tool-call',
        toolName,
        args: input as Record<string, unknown>,
      };
    }
    case 'tool-output-available': {
      // info 工具执行结果
      const toolName = (chunk as { toolName?: string }).toolName ?? 'unknown';
      const output = (chunk as { output?: unknown }).output;
      return { type: 'tool-result', toolName, result: output };
    }
    case 'tool-output-error': {
      // info 工具执行错误
      const toolName = (chunk as { toolName?: string }).toolName ?? 'unknown';
      const errorText =
        (chunk as { errorText?: string }).errorText ?? 'tool error';
      return { type: 'tool-result', toolName, result: { error: errorText } };
    }
    case 'tool-input-start': {
      // info 工具输入流式 part 声明 - 保留 part 声明，渲染端据此建立 part 容器
      // info AI SDK 的 id 字段对应 partId，toolCallId 字段对应工具调用 ID
      const toolCallId = (chunk as { toolCallId?: string }).toolCallId ?? '';
      const partId = (chunk as { id?: string }).id;
      return partId
        ? { type: 'tool-input-start', toolCallId, partId }
        : { type: 'tool-input-start', toolCallId };
    }
    case 'tool-input-delta': {
      // info 工具输入流式增量 - 累积合并到对应 tool-input-start 声明的 part
      // info AI SDK 的 id 字段对应 partId，toolCallId 字段对应工具调用 ID
      const toolCallId = (chunk as { toolCallId?: string }).toolCallId ?? '';
      const inputTextDelta = (chunk as { inputTextDelta?: string }).inputTextDelta ?? '';
      const partId = (chunk as { id?: string }).id;
      return partId
        ? { type: 'tool-input-delta', toolCallId, inputTextDelta, partId }
        : { type: 'tool-input-delta', toolCallId, inputTextDelta };
    }
    default:
      // info 其他类型暂不转换（start/end 等控制信号由流消费循环处理）
      return null;
  }
}

