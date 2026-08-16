/**
 * /v1/messages 路由（Anthropic Messages API）
 */

import { Elysia } from 'elysia'
import { encode } from 'gpt-tokenizer'

import { processMessage } from '../proxyStream'
import { CountTokensBodySchema, MessagesBodySchema } from './schemas'

// info 真实 token 计数（gpt-tokenizer o200k_base BPE 编码，与 OpenAI/GPT-4o 精度一致）
// info 此前为字符数/1.5 的粗略估算，与供应商 token 统计偏差大
// info tokenizer 仅对文本有效，图片/工具调用开销由调用方单独估算
function tokenCount(text: string): number {
  if (!text) return 0
  return encode(text).length
}

/** 估算图片 token 数。 */
function estimateImageTokens(source: { type?: unknown; data?: unknown } | null | undefined): number {
  if (source?.type === 'base64' && typeof source.data === 'string') {
    return Math.floor((source.data.length * 0.75) / 100)
  }
  return 1000
}

/** 估算 token 总数。 */
export function estimateTokenCount(input: {
  messages: Array<{ role: string; content?: unknown }>
  system?: unknown
}): number {
  const { messages, system } = input
  let totalTokens = 0

  if (system) {
    if (typeof system === 'string') {
      totalTokens += tokenCount(system)
    } else if (Array.isArray(system)) {
      for (const block of system) {
        if (block && block.type === 'text' && typeof block.text === 'string') {
          totalTokens += tokenCount(block.text)
        }
      }
    }
  }

  for (const msg of messages) {
    if (typeof msg.content === 'string') {
      totalTokens += tokenCount(msg.content)
    } else if (Array.isArray(msg.content)) {
      for (const block of msg.content) {
        if (!block || typeof block !== 'object') continue
        if (block.type === 'text' && typeof block.text === 'string') {
          totalTokens += tokenCount(block.text)
        } else if (block.type === 'image') {
          totalTokens += estimateImageTokens(block.source)
        } else if (block.type === 'tool_use') {
          if (typeof block.name === 'string') totalTokens += tokenCount(block.name)
          if (block.input !== undefined) totalTokens += tokenCount(JSON.stringify(block.input))
          totalTokens += 10
        } else if (block.type === 'tool_result') {
          if (typeof block.content === 'string') {
            totalTokens += tokenCount(block.content)
          } else if (Array.isArray(block.content)) {
            for (const item of block.content) {
              if (typeof item === 'string') {
                totalTokens += tokenCount(item)
              } else if (item && typeof item === 'object' && item.type === 'text' && typeof item.text === 'string') {
                totalTokens += tokenCount(item.text)
              } else if (item && typeof item === 'object' && item.type === 'image') {
                totalTokens += estimateImageTokens(item.source)
              }
            }
          }
          totalTokens += 10
        }
      }
    }
    totalTokens += 3
  }

  return totalTokens
}

/** Anthropic 错误信封。 */
const invalidRequest = (message: string) => ({
  type: 'error' as const,
  error: { type: 'invalid_request_error', message },
})

/** /v1/messages 路由。 */
export const messagesRoutes = new Elysia({ prefix: '/messages' })
  .post(
    '/',
    ({ body, headers, request }) => {
      return processMessage({
        params: body,
        inputFormat: 'anthropic',
        outputFormat: 'anthropic',
        signal: request.signal,
        // info 透传 HTTP headers，processMessage 从自定义 header 提取 providerKey
        headers: headers as Record<string, string | string[] | undefined>,
      })
    },
    {
      body: MessagesBodySchema,
      detail: { tags: ['Messages'], summary: 'Create message' },
    },
  )
  .post(
    '/count_tokens',
    ({ body, status }) => {
      if (!body.model) return status(400, invalidRequest('model parameter is required'))
      return {
        input_tokens: estimateTokenCount({
          messages: body.messages as Array<{ role: string; content?: unknown }>,
          system: body.system,
        }),
      }
    },
    {
      body: CountTokensBodySchema,
      detail: { tags: ['Messages'], summary: 'Count tokens for messages' },
    },
  )