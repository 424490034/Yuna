// info 兼容映射 — ChatMessage ↔ YuanUIMessage 双向转换

import type { ChatMessage, ToolCallRecord } from '../types';
import type { YuanUIMessage } from './message';
import type { TextPart, ReasoningPart, ToolCallPart } from './parts';

// info 旧 ChatMessage → 新 YuanUIMessage（渐进迁移正向映射）
export function toYuanUIMessage(old: ChatMessage): YuanUIMessage {
  // info 收集 parts
  const parts: Array<TextPart | ReasoningPart | ToolCallPart> = [];

  // info thinking → ReasoningPart
  if (old.thinking) {
    parts.push({
      type: 'reasoning',
      id: `${old.id}-reasoning`,
      timestamp: old.timestamp,
      text: old.thinking,
    });
  }

  // info toolCalls → ToolCallPart[]
  if (old.toolCalls && old.toolCalls.length > 0) {
    for (let i = 0; i < old.toolCalls.length; i++) {
      const tc = old.toolCalls[i];
      const toolPartId = `${old.id}-tool-${i}`;
      parts.push({
        type: 'tool-call',
        id: toolPartId,
        timestamp: old.timestamp,
        toolCallId: toolPartId,
        toolName: tc.toolName,
        args: tc.args,
      });
    }
  }

  // info content → TextPart
  parts.push({
    type: 'text',
    id: `${old.id}-text`,
    timestamp: old.timestamp,
    text: old.content,
  });

  return {
    id: old.id,
    role: old.role,
    content: old.content,
    parts,
    metadata: {
      status: 'success',
    },
    createdAt: old.timestamp,
    updatedAt: old.timestamp,
  };
}

// info 新 YuanUIMessage → 旧 ChatMessage（降级映射，part-first → content 字符串）
export function fromYuanUIMessage(msg: YuanUIMessage): ChatMessage {
  // info 拼接文本内容
  const textParts = msg.parts.filter((p) => p.type === 'text') as TextPart[];
  const content = textParts.map((p) => p.text).join('\n');

  // info 提取思考内容
  const reasoningParts = msg.parts.filter((p) => p.type === 'reasoning') as ReasoningPart[];
  const thinking = reasoningParts.map((p) => p.text).join('\n') || undefined;

  // info 提取工具调用
  const toolCallParts = msg.parts.filter((p) => p.type === 'tool-call') as ToolCallPart[];
  const toolCalls: ToolCallRecord[] | undefined = toolCallParts.length > 0
    ? toolCallParts.map((p) => ({
        toolName: p.toolName,
        args: p.args,
        result: undefined,
        status: 'done' as const,
      }))
    : undefined;

  return {
    id: msg.id,
    role: msg.role,
    content,
    timestamp: msg.createdAt,
    thinking,
    toolCalls,
  };
}
