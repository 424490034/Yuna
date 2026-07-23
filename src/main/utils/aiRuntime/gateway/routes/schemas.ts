/**
 * 共享请求/响应 Schema 定义
 *
 * 使用 Zod 对请求体做宽松校验，确保必要字段存在，其余字段透传。
 */

import * as z from 'zod'

/** 消息条目。 */
const MessageEntry = z.looseObject({ role: z.string() })

/** Token 计数的消息条目。 */
const CountTokensEntry = z.looseObject({ role: z.string(), content: z.unknown() })

/** Responses API 输入条目。 */
const InputItem = z.looseObject({})

/** POST /v1/chat/completions 请求体。 */
export const ChatCompletionBodySchema = z.looseObject({
  model: z.string().min(1, 'Model is required'),
  messages: z.array(MessageEntry).min(1, 'Messages are required'),
  stream: z.boolean().optional(),
})

/** POST /v1/responses 请求体。 */
export const ResponsesBodySchema = z.looseObject({
  model: z.string().min(1, 'Model is required'),
  input: z.union([z.string(), z.array(InputItem)]),
  stream: z.boolean().optional(),
})

/** POST /v1/messages 请求体。 */
export const MessagesBodySchema = z.looseObject({
  model: z.string().min(1, 'Model is required'),
  messages: z.array(MessageEntry).min(1, 'Messages are required'),
  stream: z.boolean().optional(),
})

/** POST /v1/messages/count_tokens 请求体。 */
export const CountTokensBodySchema = z.looseObject({
  messages: z.array(CountTokensEntry).min(1, 'messages parameter is required'),
  model: z.string().optional(),
  system: z.unknown().optional(),
})

/** POST /v1beta/models/{model}:{generateContent|streamGenerateContent|countTokens} 请求体。 */
export const GeminiGenerateContentBodySchema = z.looseObject({
  contents: z.array(z.looseObject({})).min(1, 'contents are required'),
})