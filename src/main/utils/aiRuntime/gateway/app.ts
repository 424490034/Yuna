/**
 * API Gateway 应用组装
 *
 * 适配：移除 @elysia/openapi、DataApiError 引用
 */

import { bearer } from '@elysia/bearer'
import { cors } from '@elysia/cors'
import { node } from '@elysia/node'
import { Elysia } from 'elysia'
import { v4 as uuidv4 } from 'uuid'

import { gatewayErrorHandler, buildAuthErrorResponse } from './errors'
import { authorizeApiRequestDetailed } from './middleware/auth'
import { applyGatewayRateLimit } from './middleware/rateLimit'
import { screenRequestSource } from './middleware/sourceGuard'
import { chatRoutes } from './routes/chat'
import { geminiRoutes } from './routes/gemini'
import { knowledgeRoutes } from './routes/knowledge'
import { mcpRoutes } from './routes/mcp'
import { messagesRoutes } from './routes/messages'
import { modelsRoutes } from './routes/models'
import { responsesRoutes } from './routes/responses'

// info P2-6: 请求体大小上限（10MB），超过直接拒绝 413
const MAX_BODY_BYTES = 10 * 1024 * 1024

/** 受保护的 /v1 API 路由。 */
const v1Routes = new Elysia({ prefix: '/v1' })
  .use(bearer())
  .guard({
    as: 'scoped',
    beforeHandle: ({ bearer, headers, set, request }) => {
      // info 三方言凭据：Anthropic x-api-key > OpenAI Bearer > Gemini x-goog-api-key / ?key=
      const googleApiKey =
        headers['x-goog-api-key'] ??
        new URL(request.url).searchParams.get('key') ??
        undefined
      const decision = authorizeApiRequestDetailed(headers['x-api-key'], bearer, googleApiKey)
      if (!decision.allowed) {
        set.status = decision.failure.status
        // info P2-8: 按请求路径 dialect 输出规范错误信封，兼容 Anthropic/OpenAI SDK 解析
        return buildAuthErrorResponse(request, decision.failure.status, decision.failure.error)
      }
      // info 按 API Key 身份执行限流：拒绝时返回 429 + Retry-After + 方言错误信封
      const rejection = applyGatewayRateLimit(request, decision.identity)
      if (rejection) {
        set.status = 429
        set.headers['retry-after'] = String(rejection.retryAfterSeconds)
        return rejection.body
      }
      return undefined
    },
  })
  .use(messagesRoutes)
  .use(chatRoutes)
  .use(responsesRoutes)
  .use(modelsRoutes)
  // info MCP 代理与知识库路由（外部 CLI 免配置挂载平台能力）
  .use(mcpRoutes)
  .use(knowledgeRoutes)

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
    .onRequest(({ request, set }) => {
      // info 来源守卫：只接受回环 peer 与回环 Host（防局域网暴露 / DNS rebinding）
      const sourceRejection = screenRequestSource(request)
      if (sourceRejection) {
        set.status = 403
        return {
          error: {
            message: sourceRejection,
            type: 'invalid_request_error',
            code: 'forbidden',
          },
        }
      }
      set.headers['x-request-id'] = uuidv4()
      // info P2-6: Content-Length 校验，超限拒绝 413（防止超大请求体拖垮网关）
      const contentLength = Number(request.headers.get('content-length'))
      if (!Number.isNaN(contentLength) && contentLength > MAX_BODY_BYTES) {
        set.status = 413
        return {
          error: {
            message: `Request body too large (max ${MAX_BODY_BYTES / 1024 / 1024}MB)`,
            type: 'invalid_request_error',
            code: 'payload_too_large',
          },
        }
      }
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
    .use(geminiRoutes)
    .use(v1Routes)

  return app
}

export type ApiGatewayApp = ReturnType<typeof buildApp>