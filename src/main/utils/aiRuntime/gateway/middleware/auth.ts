/**
 * API Gateway 认证中间件
 *
 * 验证 x-api-key / Bearer token，使用 timing-safe 比较。
 * 适配：移除 @application 的 PreferenceService 引用，改为环境变量/gateway 配置。
 */

import crypto from 'crypto'

import { ensureGatewayApiKey } from '../apiKeyStore'
import { apiKeyManager } from '../../../nodeServer/server/gateway/ApiKeyManager'

/**
 * 获取 API Key 配置
 * 优先复用 GATEWAY_API_KEY 环境变量，否则读取持久化 key（首次自动生成），
 * 与 settingsBuilder 注入 CLI env 的 key 同口径，避免 fail-closed 导致网关模式全部 401。
 */
function getApiKey(): string {
  return ensureGatewayApiKey()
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

// info 认证通过后的网关身份（用于限流等后续中间件）
export interface GatewayAuthIdentity {
  // info 网关内部 key 标识
  keyId: string;
  // info 每分钟速率限制（缺省表示不限制）
  rateLimitPerMinute?: number;
}

// info 认证判定结果
export type AuthDecision =
  | { allowed: true; identity: GatewayAuthIdentity }
  | { allowed: false; failure: AuthFailure };

/**
 * 验证 API 请求的认证凭据，并返回调用方身份。
 * 支持三种凭据格式：x-api-key（Anthropic）、Bearer token（OpenAI）、x-goog-api-key（Gemini）。
 */
export const authorizeApiRequestDetailed = (
  xApiKey: string | undefined,
  bearerToken: string | undefined,
  googleApiKey?: string,
): AuthDecision => {
  const token = xApiKey?.trim() || bearerToken?.trim() || googleApiKey?.trim()

  const apiKey = getApiKey()

  // info fail-closed：未配置 API Key 时拒绝所有请求
  // info 防止 Gateway 在无认证状态下暴露 AI 能力
  if (!apiKey) {
    return {
      allowed: false,
      failure: { status: 401, error: 'Unauthorized: gateway API key not configured' },
    }
  }

  if (!token) {
    return {
      allowed: false,
      failure: { status: 401, error: 'Unauthorized: missing credentials' },
    }
  }

  if (isValidToken(token, apiKey)) {
    // info 静态网关 key 由设置注入，不限速（避免打断 CLI 长会话）
    // info 静态 key 也套用默认限流，避免无上限使用
    return { allowed: true, identity: { keyId: 'gateway-static', rateLimitPerMinute: 600 } }
  }

  // info P2-key: 明文 key 校验失败时，追加校验 nodeServer ApiKeyManager 管理的哈希 key
  // info 双套 key 体系互斥兼容：ApiKeyManager 由 backgroundInit 完成 init，此处只读校验，
  // info 不修改其状态，不影响 nodeServer 管理面（apiKeyList/Create/Revoke）
  const managed = apiKeyManager.verify(token)
  if (managed?.valid) {
    return {
      allowed: true,
      identity: {
        keyId: managed.keyId,
        rateLimitPerMinute: managed.rateLimitPerMinute,
      },
    }
  }

  return { allowed: false, failure: { status: 403, error: 'Forbidden' } }
}

/**
 * 验证 API 请求的认证凭据。
 * 返回 AuthFailure 表示拒绝请求，undefined 表示放行。
 */
export const authorizeApiRequest = (
  xApiKey: string | undefined,
  bearerToken: string | undefined,
  googleApiKey?: string,
): AuthFailure | undefined => {
  const decision = authorizeApiRequestDetailed(xApiKey, bearerToken, googleApiKey)
  return decision.allowed ? undefined : decision.failure
}