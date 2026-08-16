/**
 * /v1/chat/completions 路由（OpenAI Chat Completions）
 */

import { Elysia } from 'elysia'

import { processMessage } from '../proxyStream'
import { ChatCompletionBodySchema } from './schemas'

/** POST /v1/chat/completions 路由。 */
export const chatRoutes = new Elysia({ prefix: '/chat' }).post(
  '/completions',
  ({ body, headers, request }) =>
    processMessage({
      params: body,
      inputFormat: 'openai',
      outputFormat: 'openai',
      signal: request.signal,
      // info P2-5: 透传 HTTP headers，processMessage 从自定义 header 提取 providerKey
      headers: headers as Record<string, string | string[] | undefined>,
    }),
  {
    body: ChatCompletionBodySchema,
    detail: { tags: ['Chat'], summary: 'Create chat completion' },
  },
)