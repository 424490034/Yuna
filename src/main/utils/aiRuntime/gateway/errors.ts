/**
 * API Gateway 错误处理
 *
 * 多方言错误处理（anthropic/openai/google/rest）
 * 适配：移除 @shared/data/api/errors 的 DataApiError 引用
 * 移除 @main/core/platform 的 isDev 引用（使用 process.env.NODE_ENV）
 */

import type { ErrorHandler } from 'elysia'

import type { OutputFormat } from './adapters'

const isDev = (): boolean => process.env.NODE_ENV !== 'production'

type GatewayErrorContext = Parameters<ErrorHandler<Record<string, never>>>[0]

const messageOf = (error: unknown, fallback: string): string =>
  error instanceof Error && error.message ? error.message : fallback

/** Anthropic dialect envelope. */
const anthropicEnvelope = (type: string, message: string) => ({
  type: 'error' as const,
  error: { type, message },
})

/** OpenAI dialect envelope. */
const openaiEnvelope = (type: string, message: string, code: string) => ({
  error: { message, type, code },
})

/** REST dialect envelope. */
const restEnvelope = (code: string, message: string, details?: Record<string, unknown>) => ({
  error: { code, message, ...(details ? { details } : {}) },
})

/** Google (Gemini) dialect envelope. */
export const googleEnvelope = (httpStatus: number, message: string) => ({
  error: { code: httpStatus, message, status: googleStatusName(httpStatus) },
})

/** Map an HTTP status to the Google canonical `status` string. */
function googleStatusName(status: number): string {
  switch (status) {
    case 400:
      return 'INVALID_ARGUMENT'
    case 401:
      return 'UNAUTHENTICATED'
    case 403:
      return 'PERMISSION_DENIED'
    case 404:
      return 'NOT_FOUND'
    case 429:
      return 'RESOURCE_EXHAUSTED'
    case 500:
      return 'INTERNAL'
    case 503:
      return 'UNAVAILABLE'
    case 504:
      return 'DEADLINE_EXCEEDED'
    default:
      return status >= 500 ? 'INTERNAL' : 'INVALID_ARGUMENT'
  }
}

/**
 * Best-effort `{ status, message, type }` from any thrown value.
 */
function extractError(error: unknown): { status?: number; message?: string; type?: string } {
  if (error === null || typeof error !== 'object') return {}
  const e = error as {
    status?: unknown
    statusCode?: unknown
    message?: unknown
    error?: { type?: unknown; message?: unknown }
  }
  const status =
    typeof e.status === 'number' ? e.status : typeof e.statusCode === 'number' ? e.statusCode : undefined
  const message =
    typeof e.error?.message === 'string' ? e.error.message : typeof e.message === 'string' ? e.message : undefined
  const type = typeof e.error?.type === 'string' ? e.error.type : undefined
  return { status, message, type }
}

/**
 * 安全的消息输出（生产环境不暴露内部错误详情）
 */
function safeMessage(status: number | undefined, message: string | undefined): string {
  const fallback = 'Internal server error'
  if (status !== undefined) return message && message.length > 0 ? message : fallback
  return isDev() && message && message.length > 0 ? message : fallback
}

/** Anthropic error `type` for a status. */
const anthropicTypeForStatus = (status: number): string => {
  if (status === 401 || status === 403) return 'authentication_error'
  if (status === 404) return 'not_found_error'
  if (status === 429) return 'rate_limit_error'
  if (status >= 500) return 'api_error'
  return 'invalid_request_error'
}

/**
 * 将未知错误转换为 Anthropic 错误信封格式。
 */
function transformAnthropicError(error: unknown): {
  statusCode: number
  errorResponse: { type: 'error'; error: { type: string; message: string; requestId?: string } }
} {
  const { status, message, type } = extractError(error)
  const statusCode = status ?? 500
  const errorType = type ?? anthropicTypeForStatus(statusCode)
  const requestId =
    error !== null && typeof error === 'object' && typeof (error as { request_id?: unknown }).request_id === 'string'
      ? (error as { request_id: string }).request_id
      : undefined
  return {
    statusCode,
    errorResponse: {
      type: 'error',
      error: { type: errorType, message: safeMessage(status, message), requestId },
    },
  }
}

/** OpenAI error `{ type, code }` for a status. */
const openaiTypeAndCodeForStatus = (status: number): { type: string; code: string } => {
  if (status === 401) return { type: 'authentication_error', code: 'invalid_api_key' }
  if (status === 403) return { type: 'forbidden_error', code: 'forbidden' }
  if (status === 404) return { type: 'not_found_error', code: 'not_found' }
  if (status === 429) return { type: 'rate_limit_error', code: 'rate_limit_exceeded' }
  if (status >= 500) return { type: 'server_error', code: 'internal_error' }
  return { type: 'invalid_request_error', code: 'bad_request' }
}

/**
 * 将未知错误转换为 OpenAI 错误信封格式。
 */
function transformOpenAiError(error: unknown): {
  statusCode: number
  errorResponse: { error: { message: string; type: string; code: string } }
} {
  const { status, message } = extractError(error)
  const statusCode = status ?? 500
  const { type, code } = openaiTypeAndCodeForStatus(statusCode)
  return {
    statusCode,
    errorResponse: { error: { message: safeMessage(status, message), type, code } },
  }
}

/**
 * 将未知错误转换为 Google (Gemini) 错误信封格式。
 */
function transformGoogleError(error: unknown): {
  statusCode: number
  errorResponse: { error: { code: number; message: string; status: string } }
} {
  const { status, message } = extractError(error)
  const statusCode = status ?? 500
  return { statusCode, errorResponse: googleEnvelope(statusCode, safeMessage(status, message)) }
}

/**
 * 构建流式错误帧（用于流中断或超时）。
 */
export function buildStreamErrorFrame(outputFormat: OutputFormat, error: unknown): string {
  if (outputFormat === 'anthropic') {
    const { errorResponse } = transformAnthropicError(error)
    return `event: error\ndata: ${JSON.stringify(errorResponse)}\n\n`
  }
  if (outputFormat === 'gemini') {
    const { errorResponse } = transformGoogleError(error)
    return `data: ${JSON.stringify(errorResponse)}\n\n`
  }
  const { errorResponse } = transformOpenAiError(error)
  if (outputFormat === 'openai-responses') {
    const { message, code } = errorResponse.error
    return `event: error\ndata: ${JSON.stringify({ type: 'error', code, message })}\n\n`
  }
  return `data: ${JSON.stringify(errorResponse)}\n\n`
}

/** Anthropic-dialect error handler. */
export function anthropicErrorHandler({ code, error, status }: GatewayErrorContext) {
  if (code === 'VALIDATION') {
    return status(400, anthropicEnvelope('invalid_request_error', messageOf(error, 'Invalid request parameters')))
  }
  if (code === 'NOT_FOUND') {
    return status(404, anthropicEnvelope('not_found_error', 'Not found'))
  }
  if (code === 'PARSE') {
    return status(400, anthropicEnvelope('invalid_request_error', 'Malformed request body'))
  }

  const { statusCode, errorResponse } = transformAnthropicError(error)
  return status(statusCode, errorResponse)
}

/** OpenAI-dialect error handler. */
export function openaiErrorHandler({ code, error, status }: GatewayErrorContext) {
  if (code === 'VALIDATION') {
    return status(
      400,
      openaiEnvelope('invalid_request_error', messageOf(error, 'Invalid request parameters'), 'invalid_parameters'),
    )
  }
  if (code === 'NOT_FOUND') {
    return status(404, openaiEnvelope('not_found_error', 'Not found', 'not_found'))
  }
  if (code === 'PARSE') {
    return status(400, openaiEnvelope('invalid_request_error', 'Malformed request body', 'parse_error'))
  }

  const { statusCode, errorResponse } = transformOpenAiError(error)
  return status(statusCode, errorResponse)
}

/** Google-dialect error handler. */
export function googleErrorHandler({ code, error, status }: GatewayErrorContext) {
  if (code === 'VALIDATION') {
    return status(400, googleEnvelope(400, messageOf(error, 'Invalid request parameters')))
  }
  if (code === 'NOT_FOUND') {
    return status(404, googleEnvelope(404, 'Not found'))
  }
  if (code === 'PARSE') {
    return status(400, googleEnvelope(400, 'Malformed request body'))
  }

  const { statusCode, errorResponse } = transformGoogleError(error)
  return status(statusCode, errorResponse)
}

/** REST error handler. */
export function restErrorHandler({ code, error, status }: GatewayErrorContext) {
  if (code === 'VALIDATION') {
    return status(422, restEnvelope('VALIDATION_ERROR', messageOf(error, 'Invalid request parameters')))
  }
  if (code === 'NOT_FOUND') {
    return status(404, restEnvelope('NOT_FOUND', 'Not found'))
  }
  if (code === 'PARSE') {
    return status(400, restEnvelope('BAD_REQUEST', 'Malformed request body'))
  }

  return status(500, restEnvelope('INTERNAL_SERVER_ERROR', 'Internal server error'))
}

/** Select the response dialect from the request path. */
function dialectForPath(request: Request): 'anthropic' | 'openai' | 'google' | 'rest' {
  let pathname = ''
  try {
    pathname = new URL(request.url).pathname
  } catch {
    return 'rest'
  }
  if (pathname.startsWith('/v1/messages')) return 'anthropic'
  if (pathname.startsWith('/v1/chat') || pathname.startsWith('/v1/responses')) return 'openai'
  if (pathname.startsWith('/v1beta')) return 'google'
  return 'rest'
}

/**
 * P2-8: 构建认证失败（401/403）的方言错误信封。
 * Anthropic 期望 { type:'error', error:{ type, message } }，OpenAI 期望 { error:{ message, type, code } }。
 */
export function buildAuthErrorResponse(
  request: Request,
  status: number,
  message: string,
): Record<string, unknown> {
  const dialect = dialectForPath(request)
  if (dialect === 'anthropic') {
    const type = status === 401 ? 'authentication_error' : 'invalid_request_error'
    return anthropicEnvelope(type, message)
  }
  if (dialect === 'google') {
    return googleEnvelope(status, message)
  }
  if (dialect === 'openai') {
    const { type, code } = openaiTypeAndCodeForStatus(status)
    return openaiEnvelope(type, message, code)
  }
  return restEnvelope(status === 401 ? 'UNAUTHORIZED' : 'FORBIDDEN', message)
}

/**
 * 构建限流（429）的方言错误信封。
 * 与认证失败共用路径方言判定，保证三种 SDK 都能解析。
 */
export function buildRateLimitErrorResponse(
  request: Request,
  retryAfterSeconds: number,
): Record<string, unknown> {
  const message = `Rate limit exceeded. Retry after ${retryAfterSeconds}s.`
  const dialect = dialectForPath(request)
  if (dialect === 'anthropic') {
    return anthropicEnvelope('rate_limit_error', message)
  }
  if (dialect === 'google') {
    return googleEnvelope(429, message)
  }
  if (dialect === 'openai') {
    const { type, code } = openaiTypeAndCodeForStatus(429)
    return openaiEnvelope(type, message, code)
  }
  return restEnvelope('RATE_LIMITED', message)
}

/**
 * 根错误处理器，根据请求路径选择方言。
 */
export function gatewayErrorHandler(ctx: GatewayErrorContext) {
  switch (dialectForPath(ctx.request)) {
    case 'anthropic':
      return anthropicErrorHandler(ctx)
    case 'openai':
      return openaiErrorHandler(ctx)
    case 'google':
      return googleErrorHandler(ctx)
    default:
      return restErrorHandler(ctx)
  }
}