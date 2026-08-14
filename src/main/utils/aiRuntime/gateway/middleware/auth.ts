/**
 * API Gateway 认证中间件
 *
 * 验证 x-api-key / Bearer token，使用 timing-safe 比较。
 * 适配：移除 @application 的 PreferenceService 引用，改为环境变量/gateway 配置。
 */

import crypto from 'crypto'

/**
 * 获取 API Key 配置
 * 优先从环境变量读取，否则返回空字符串
 */
function getApiKey(): string {
  return process.env.GATEWAY_API_KEY ?? ''
}

const isValidToken = (token: string, apiKey: string): boolean => {
  const tokenBuf = Buffer.from(token, 'utf8')
  const keyBuf = Buffer.from(apiKey, 'utf8')
  if (tokenBuf.length !== keyBuf.length) {
    return false
  }
  return crypto.timingSafeEqual(tokenBuf, keyBuf)
}

export type AuthFailure = { status: 401 | 403; error: string }

/**
 * 验证 API 请求的认证凭据。
 * 支持三种凭据格式：x-api-key（Anthropic）、Bearer token（OpenAI）、x-goog-api-key（Gemini）。
 * 返回 AuthFailure 表示拒绝请求，undefined 表示放行。
 */
export const authorizeApiRequest = (
  xApiKey: string | undefined,
  bearerToken: string | undefined,
  googleApiKey?: string,
): AuthFailure | undefined => {
  const token = xApiKey?.trim() || bearerToken?.trim() || googleApiKey?.trim()

  const apiKey = getApiKey()

  // info fail-closed：未配置 API Key 时拒绝所有请求
  // info 防止 Gateway 在无认证状态下暴露 AI 能力
  if (!apiKey) {
    return { status: 401, error: 'Unauthorized: gateway API key not configured' }
  }

  if (!token) {
    return { status: 401, error: 'Unauthorized: missing credentials' }
  }

  if (isValidToken(token, apiKey)) {
    return undefined
  }

  return { status: 403, error: 'Forbidden' }
}