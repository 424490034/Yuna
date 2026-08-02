/**
 * /v1/messages 路由（Anthropic Messages API）
 */

import { Elysia } from 'elysia'

import { processMessage } from '../proxyStream'
import { CountTokensBodySchema, MessagesBodySchema } from './schemas'

/** 粗略的 token 估算。 */
function approximateTokenSize(text: string): number {
  // 简单估算：中英文混合约 1 token/1.5 字符
  return Math.ceil(text.length / 1.5)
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
      totalTokens += approximateTokenSize(system)
    } else if (Array.isArray(system)) {
      for (const block of system) {
        if (block && block.type === 'text' && typeof block.text === 'string') {
          totalTokens += approximateTokenSize(block.text)
        }
      }
    }
  }

  for (const msg of messages) {
    if (typeof msg.content === 'string') {
      totalTokens += approximateTokenSize(msg.content)
    } else if (Array.isArray(msg.content)) {
      for (const block of msg.content) {
        if (!block || typeof block !== 'object') continue
        if (block.type === 'text' && typeof block.text === 'string') {
          totalTokens += approximateTokenSize(block.text)
        } else if (block.type === 'image') {
          totalTokens += estimateImageTokens(block.source)
        } else if (block.type === 'tool_use') {
          if (typeof block.name === 'string') totalTokens += approximateTokenSize(block.name)
          if (block.input !== undefined) totalTokens += approximateTokenSize(JSON.stringify(block.input))
          totalTokens += 10
        } else if (block.type === 'tool_result') {
          if (typeof block.content === 'string') {
            totalTokens += approximateTokenSize(block.content)
          } else if (Array.isArray(block.content)) {
            for (const item of block.content) {
              if (typeof item === 'string') {
                totalTokens += approximateTokenSize(item)
              } else if (item && typeof item === 'object' && item.type === 'text' && typeof item.text === 'string') {
                totalTokens += approximateTokenSize(item.text)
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