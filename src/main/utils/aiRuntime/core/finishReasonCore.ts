/**
 * finishReasonCore — OpenAI 兼容 finish_reason 归一化纯核心。
 *
 * 口径：
 * - 大小写折叠：网关直连 Gemini 时可能回传大写 `STOP`/`MAX_TOKENS`，折叠后按同义处理；
 * - 长度停语义：`length`/`max_tokens`/`model_length`（Mistral 上下文到顶）统一归为 `length`，
 *   避免被当作 provider 错误中断整轮；
 * - 未知原因保留 `other`，由调用方按非终止语义处理。
 */

import type { LanguageModelV3FinishReason } from '@ai-sdk/provider';

/**
 * 归一化 OpenAI 兼容 finish_reason 为统一停止原因。
 * @param raw 原始 finish_reason（可能为大写或空值）
 */
export function normalizeFinishReason(
  raw: string | null | undefined,
): LanguageModelV3FinishReason {
  if (typeof raw !== 'string') {
    return { unified: 'other', raw: undefined };
  }
  // info 大小写折叠后再判定：上游厂商大小写不统一，裸大写不应落入 other
  const normalized = raw.toLowerCase();
  switch (normalized) {
    case 'stop':
      return { unified: 'stop', raw };
    case 'length':
    case 'max_tokens':
    case 'model_length':
      return { unified: 'length', raw };
    case 'content_filter':
      return { unified: 'content-filter', raw };
    case 'tool_calls':
      return { unified: 'tool-calls', raw };
    case 'error':
      return { unified: 'error', raw };
    default:
      return { unified: 'other', raw };
  }
}
