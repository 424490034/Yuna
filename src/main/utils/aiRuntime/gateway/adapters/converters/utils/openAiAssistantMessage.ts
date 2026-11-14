/**
 * OpenAI assistant 消息转换
 *
 * 负责 reasoning_content / 文本 / tool_calls 到 AI SDK UIMessage 的映射，
 * 并在回放时携带 Gemini 思考签名（消息级签名 + 每调用 extra_content）。
 */

import type { DynamicToolUIPart, ReasoningUIPart, UIMessage } from 'ai'

import type { ThoughtSignatureReplayMode } from '../../../../compat/thoughtSignatureCompatCore'
import type { ExtendedAssistantMessage } from '../OpenAiMessageConverter'
import {
  readMessageSignatureMetadata,
  readToolCallSignatureMetadata
} from './openAiThoughtSignatureBridge'

/** assistant 消息转换参数 */
export interface ConvertOpenAiAssistantMessageParams {
  msg: ExtendedAssistantMessage
  /** 已收集的工具结果（tool_call_id → 文本结果） */
  toolResultOutputs: Map<string, string>
  /** 思考签名回放形态 */
  signatureReplayMode: ThoughtSignatureReplayMode
  /** 消息 id（由调用方生成，保证同一条消息内 part 一致） */
  messageId: string
}

/** 转换 assistant 消息（无有效 part 时返回 null） */
export function convertOpenAiAssistantMessage(
  params: ConvertOpenAiAssistantMessageParams
): UIMessage | null {
  const { msg, toolResultOutputs, signatureReplayMode, messageId } = params
  const parts: UIMessage['parts'] = []
  // info 能力位关闭时剥离历史签名，避免回放失配
  const messageMetadata = readMessageSignatureMetadata(msg, signatureReplayMode)

  // reasoning_content (DeepSeek-style thinking)
  if (msg.reasoning_content) {
    const p: ReasoningUIPart = { type: 'reasoning', text: msg.reasoning_content }
    // info 消息级签名回放到 reasoning part，交由 Google provider 原样重发
    if (messageMetadata) p.providerMetadata = messageMetadata
    parts.push(p)
  }

  if (msg.content) {
    if (typeof msg.content === 'string') {
      parts.push({ type: 'text', text: msg.content })
    } else if (Array.isArray(msg.content)) {
      for (const part of msg.content) {
        if (part.type === 'text' && part.text) parts.push({ type: 'text', text: part.text })
      }
    }
  }

  for (const toolCall of msg.tool_calls ?? []) {
    if (toolCall.type !== 'function') continue
    let input: unknown
    try {
      input = JSON.parse(toolCall.function.arguments)
    } catch {
      input = { raw: toolCall.function.arguments }
    }
    const hasResult = toolResultOutputs.has(toolCall.id)
    const base = {
      type: 'dynamic-tool' as const,
      toolName: toolCall.function.name,
      toolCallId: toolCall.id
    }
    // info extra_content 是 OpenAI 兼容 Gemini 的每调用签名载体，原样映射回 provider metadata
    const callMetadata = readToolCallSignatureMetadata(toolCall, signatureReplayMode)
    const part: DynamicToolUIPart = hasResult
      ? {
          ...base,
          state: 'output-available',
          input,
          output: toolResultOutputs.get(toolCall.id),
          ...(callMetadata ? { callProviderMetadata: callMetadata } : {})
        }
      : {
          ...base,
          state: 'input-available',
          input,
          ...(callMetadata ? { callProviderMetadata: callMetadata } : {})
        }
    parts.push(part)
  }

  if (parts.length > 0) return { id: messageId, role: 'assistant', parts }
  return null
}
