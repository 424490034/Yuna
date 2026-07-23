/**
 * API Gateway 应用组装
 *
 * 适配：移除 @elysia/openapi、DataApiError 引用
 * 移除 knowledgeRoutes、geminiRoutes
 */

import { bearer } from '@elysia/bearer'
import { cors } from '@elysia/cors'
import { node } from '@elysia/node'
import { Elysia } from 'elysia'
import { v4 as uuidv4 } from 'uuid'

import { gatewayErrorHandler } from './errors'
import { authorizeApiRequest } from './middleware/auth'
import { chatRoutes } from './routes/chat'
import { messagesRoutes } from './routes/messages'
import { modelsRoutes } from './routes/models'
import { responsesRoutes } from './routes/responses'

/** 受保护的 /v1 API 路由。 */
const v1Routes = new Elysia({ prefix: '/v1' })
  .use(bearer())
  .guard({
    as: 'scoped',
    beforeHandle: ({ bearer, headers, set }) => {
      const failure = authorizeApiRequest(headers['x-api-key'], bearer)
      if (!failure) return undefined
      set.status = failure.status
      return { error: failure.error }
    },
  })
  .use(messagesRoutes)
  .use(chatRoutes)
  .use(responsesRoutes)
  .use(modelsRoutes)

/**
 * 构建 Elysia 应用。
 * 组装 CORS、请求日志、错误处理、路由等。
 */
export function buildApp() {
  const app = new Elysia({ adapter: node() })
    .use(
      cors({
        origin: true,
        allowedHeaders: true,
        methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
      }),
    )
    // 请求 ID 和时间戳
    .onRequest(({ set }) => {
      set.headers['x-request-id'] = uuidv4()
    })
    .derive(() => ({ requestStartedAt: Date.now() }))
    .onAfterResponse(({ request, path, set, requestStartedAt }) => {
      const durationMs = typeof requestStartedAt === 'number' ? Date.now() - requestStartedAt : undefined
      console.log(`[Gateway] ${request.method} ${path} → ${set.status} (${durationMs ?? '?'}ms)`)
    })
    // 根错误处理器
    .onError(gatewayErrorHandler)
    // 健康检查
    .get(
      '/health',
      () => ({
        status: 'ok',
        timestamp: new Date().toISOString(),
        version: process.env.npm_package_version || '1.0.0',
      }),
      { detail: { tags: ['Health'], summary: 'Health check endpoint' } },
    )
    // API 信息
    .get(
      '/',
      () => ({
        name: 'Yuna API Gateway',
        version: '1.0.0',
        endpoints: {
          health: 'GET /health',
          chat_completions: 'POST /v1/chat/completions',
          messages: 'POST /v1/messages',
        },
      }),
      { detail: { tags: ['General'], summary: 'API information' } },
    )
    .use(v1Routes)

  return app
}

export type ApiGatewayApp = ReturnType<typeof buildApp>