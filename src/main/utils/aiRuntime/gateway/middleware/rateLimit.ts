// info 网关限流中间件接线 — 把认证身份转成限流判定与方言错误响应
import { rateLimitMiddleware } from '../../../nodeServer/server/gateway/RateLimitMiddleware';
import { buildRateLimitErrorResponse } from '../errors';
import type { GatewayAuthIdentity } from './auth';

// info 限流拒绝载荷
export interface GatewayRateLimitRejection {
  // info 建议的重试等待秒数
  retryAfterSeconds: number;
  // info 按请求路径方言构造的错误体
  body: Record<string, unknown>;
}

// info 按认证身份执行限流
// info 返回 null 表示放行；返回拒绝载荷由调用方写入 429 状态与 Retry-After 头
export function applyGatewayRateLimit(
  request: Request,
  identity: GatewayAuthIdentity,
): GatewayRateLimitRejection | null {
  const decision = rateLimitMiddleware.check(
    identity.keyId,
    identity.rateLimitPerMinute,
  );
  if (decision.allowed) {
    return null;
  }
  return {
    retryAfterSeconds: decision.retryAfterSeconds,
    body: buildRateLimitErrorResponse(request, decision.retryAfterSeconds),
  };
}
