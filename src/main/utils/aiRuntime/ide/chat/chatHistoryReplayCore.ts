// src/main/utils/aiRuntime/ide/chat/chatHistoryReplayCore.ts
/**
 * 历史消息回放内核：把结构化助手消息展开为 AI SDK v6 原生 tool 序列，
 * 并在中断/畸形/重复场景做配对修复，保证发 API 的消息序列合法。
 */

import type { ModelMessage } from 'ai';
import {
  isStructuredAssistantMessage,
  parseAgentAssistantPayload,
  dedupeToolUseIds,
  type AgentAssistantToolPart,
} from './structuredAssistantCore';

/** 中断工具调用的合成结果文案 */
export const INTERRUPTED_TOOL_RESULT = '工具调用被中断，未获得执行结果';

/** 工具块 → tool-result 输出值（中断合成 error，其余回放原文） */
function toolResultOutput(part: AgentAssistantToolPart): unknown {
  if (part.result === '') {
    return { isError: true, message: INTERRUPTED_TOOL_RESULT };
  }
  return part.result;
}

/** 结构化（或纯文本）助手内容 → ModelMessage 数组 */
export function buildAssistantModelMessages(content: string): ModelMessage[] {
  if (!isStructuredAssistantMessage(content)) {
    return [{ role: 'assistant', content }];
  }
  const payload = parseAgentAssistantPayload(content);
  if (!payload) {
    // info 畸形 JSON：整条按纯文本回放，避免历史丢失
    return [{ role: 'assistant', content }];
  }
  const deduped = dedupeToolUseIds(payload);
  /** assistant 侧内容块（文本 + tool-call） */
  const assistantContent: Array<Record<string, unknown>> = [];
  /** tool 侧结果块 */
  const toolResults: Array<Record<string, unknown>> = [];
  for (const part of deduped.parts) {
    if (part.type === 'text') {
      if (part.text) {
        assistantContent.push({ type: 'text', text: part.text });
      }
      continue;
    }
    assistantContent.push({
      type: 'tool-call',
      toolCallId: part.toolUseId,
      toolName: part.name,
      input: part.args,
    });
    toolResults.push({
      type: 'tool-result',
      toolCallId: part.toolUseId,
      toolName: part.name,
      input: part.args,
      output: toolResultOutput(part),
    });
  }
  // info 当前 ai 版本 ToolResultPart 的 output 为联合类型，回放原始文本/错误对象需按项目既有先例桥接类型
  const messages: ModelMessage[] = [{ role: 'assistant', content: assistantContent as unknown } as ModelMessage];
  if (toolResults.length > 0) {
    messages.push({ role: 'tool', content: toolResults as unknown } as ModelMessage);
  }
  return messages;
}
