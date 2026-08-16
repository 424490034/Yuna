/**
 * /v1/responses 路由（OpenAI Responses API）
 */

import { Elysia } from 'elysia'

import { processMessage } from '../proxyStream'
import { ResponsesBodySchema } from './schemas'

/** POST /v1/responses 路由。 */
export const responsesRoutes = new Elysia({ prefix: '/responses' }).post(
  '/',
  ({ body, headers, request }) =>
    processMessage({
      params: body,
      inputFormat: 'openai-responses',
      outputFormat: 'openai-responses',
      signal: request.signal,
      // info P2-5: 透传 HTTP headers，processMessage 从自定义 header 提取 providerKey
      headers: headers as Record<string, string | string[] | undefined>,
    }),
  {
    body: ResponsesBodySchema,
    detail: { tags: ['Responses'], summary: 'Create a response' },
  },
)