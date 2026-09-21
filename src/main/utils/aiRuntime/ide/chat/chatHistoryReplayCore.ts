// src/main/utils/aiRuntime/ide/chat/chatHistoryReplayCore.ts
/**
 * 历史消息回放内核：把结构化助手消息展开为 AI SDK v6 原生 tool 序列，
 * 并在中断/畸形/重复场景做配对修复，保证发 API 的消息序列合法。
 */
// info tool-result output 遵循 AI SDK ToolResultOutput 标准形状（text/error-text），避免 provider 转换层静默丢弃。

import type { ModelMessage } from 'ai';
import type { ToolResultOutput } from '@ai-sdk/provider-utils';
import {
  isStructuredAssistantMessage,
  parseAgentAssistantPayload,
  parseAgentAssistantPayloadRepaired,
  dedupeToolUseIds,
  type AgentAssistantToolPart,
  type AgentToolResultContentBlock,
} from './structuredAssistantCore';

/** 中断工具调用的合成结果文案 */
export const INTERRUPTED_TOOL_RESULT = '工具调用被中断，未获得执行结果';

/** AI SDK content 输出块（本场景使用的最小子集） */
type AiSdkContentBlock =
  | { type: 'text'; text: string }
  | { type: 'media'; data: string; mediaType: string };

/** 结构化结果块 → AI SDK content 输出块（text 直转；image → media；tool_reference 降级文本占位） */
function contentBlockFromStructured(block: AgentToolResultContentBlock): AiSdkContentBlock {
  if (block.type === 'text') {
    return { type: 'text', text: block.text };
  }
  if (block.type === 'image') {
    // info Anthropic base64 source → AI SDK media 块（多模态结果发回 provider）
    const src = (block.source ?? {}) as Record<string, unknown>;
    return {
      type: 'media',
      data: typeof src.data === 'string' ? src.data : '',
      mediaType: typeof src.media_type === 'string' ? src.media_type : 'application/octet-stream',
    };
  }
  return { type: 'text', text: `[工具引用: ${block.tool_name}]` };
}

/** 工具块 → 标准ToolResultOutput（中断/失败合成 error-text；结构化多模态走 content；其余回放文本值） */
function toolResultOutput(part: AgentAssistantToolPart): ToolResultOutput {
  if (part.result === '') {
    return { type: 'error-text', value: INTERRUPTED_TOOL_RESULT };
  }
  // info 失败工具回放 error-text：让模型把历史失败识别为错误结果而非成功文本
  if (part.success === false) {
    return { type: 'error-text', value: part.result };
  }
  // info 多模态结构化结果：展开为 AI SDK content 输出（Anthropic 循环 structuredContent 优先发回语义）
  if (Array.isArray(part.resultStructured) && part.resultStructured.length > 0) {
    return {
      type: 'content',
      value: part.resultStructured.map(contentBlockFromStructured),
    };
  }
  return { type: 'text', value: part.result };
}

/** 结构化（或纯文本）助手内容 → ModelMessage 数组 */
export function buildAssistantModelMessages(
  content: string,
  // info 跨消息 toolCallId 全局去重（apiConversationRepair globalSeenToolCallIds）：
  // 消息分支/恢复/复制场景的跨消息重复 id 会触发 provider tool_use 冲突，由调用方跨消息持有共享 set
  seenToolCallIds?: Set<string>,
): ModelMessage[] {
  if (!isStructuredAssistantMessage(content)) {
    return [{ role: 'assistant', content }];
  }
  // info 修复性解析兜底：历史脏数据（合法包络 + 尾部裸文本）按最长可解析前缀恢复，
  // 避免整条降级纯文本回放（协议 JSON 会以原文混入模型上下文）
  const payload =
    parseAgentAssistantPayload(content) ??
    parseAgentAssistantPayloadRepaired(content);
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
    // info 跨消息重复 toolUseId：整对（call+result）跳过保留首现，防 provider 端 id 冲突
    if (seenToolCallIds) {
      if (seenToolCallIds.has(part.toolUseId)) {
        continue;
      }
      seenToolCallIds.add(part.toolUseId);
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
  // info ToolResultPart 不含观察性 input 字段，且 output 为标准联合类型，桥接保留类型安全的最小 cast
  const messages: ModelMessage[] = [{ role: 'assistant', content: assistantContent as unknown } as ModelMessage];
  if (toolResults.length > 0) {
    messages.push({ role: 'tool', content: toolResults as unknown } as ModelMessage);
  }
  return messages;
}
