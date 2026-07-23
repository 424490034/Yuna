/**
 * /v1/responses 路由（OpenAI Responses API）
 */

import { Elysia } from 'elysia'

import { processMessage } from '../proxyStream'
import { ResponsesBodySchema } from './schemas'

/** POST /v1/responses 路由。 */
export const responsesRoutes = new Elysia({ prefix: '/responses' }).post(
  '/',
  ({ body, request }) =>
    processMessage({
      params: body,
      inputFormat: 'openai-responses',
      outputFormat: 'openai-responses',
      signal: request.signal,
    }),
  {
    body: ResponsesBodySchema,
    detail: { tags: ['Responses'], summary: 'Create a response' },
  },
)