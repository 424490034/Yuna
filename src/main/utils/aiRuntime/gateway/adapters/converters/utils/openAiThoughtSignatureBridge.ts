/**
 * OpenAI 输入链路的思考签名桥接
 *
 * 把 OpenAI 兼容 Gemini 的 wire 形态签名（extra_content / 消息级别名）
 * 转换为 AI SDK provider metadata，交给 Google provider 原样重发。
 */

import type { SharedV3ProviderMetadata } from '@ai-sdk/provider'

import type { ThoughtSignatureReplayMode } from '../../../../compat/thoughtSignatureCompatCore'
import {
  readGeminiExtraContentSignature,
  readGeminiMessageSignature
} from '../../../../core/thinkingSignatureReplayCore'

/** 读取 assistant 消息级签名并转换为 provider metadata */
export function readMessageSignatureMetadata(
  message: unknown,
  mode: ThoughtSignatureReplayMode
): SharedV3ProviderMetadata | undefined {
  if (mode === 'strip') return undefined
  const signature = readGeminiMessageSignature(message)
  return signature ? { google: { thoughtSignature: signature.signature } } : undefined
}

/** 读取工具调用 extra_content 签名并转换为 provider metadata */
export function readToolCallSignatureMetadata(
  toolCall: unknown,
  mode: ThoughtSignatureReplayMode
): SharedV3ProviderMetadata | undefined {
  if (mode === 'strip') return undefined
  const record =
    toolCall && typeof toolCall === 'object' ? (toolCall as Record<string, unknown>) : undefined
  const signature = readGeminiExtraContentSignature(record?.extra_content)
  return signature
    ? { [signature.namespace]: { thoughtSignature: signature.signature } }
    : undefined
}
