import type { Request, Response, NextFunction } from 'express';
import type { GatewayError } from './types';

// info 速率限制判定结果
export interface RateLimitDecision {
  // info 是否放行
  allowed: boolean;
  // info 剩余令牌数
  remaining: number;
  // info 被拒绝时建议的重试等待秒数
  retryAfterSeconds: number;
}

// info Token Bucket 速率限制
class TokenBucket {
  // info 当前令牌数
  private tokens: number;
  // info 上次填充时间
  private lastRefill: number;
  // info 最大令牌数
  private readonly maxTokens: number;
  // info 填充速率（每秒）
  private readonly refillRate: number;

  constructor(maxTokens: number, refillRate: number) {
    this.tokens = maxTokens;
    this.maxTokens = maxTokens;
    this.refillRate = refillRate;
    this.lastRefill = Date.now();
  }

  // info 尝试消费一个令牌
  consume(): boolean {
    this.refill();

    if (this.tokens >= 1) {
      this.tokens -= 1;
      return true;
    }

    return false;
  }

  // info 当前剩余令牌数（取整）
  remaining(): number {
    this.refill();
    return Math.floor(this.tokens);
  }

  // info 距离下一个令牌可用的等待秒数（至少 1 秒）
  retryAfterSeconds(): number {
    this.refill();
    const missing = Math.max(0, 1 - this.tokens);
    const seconds = this.refillRate > 0 ? missing / this.refillRate : 60;
    return Math.max(1, Math.ceil(seconds));
  }

  // info 填充令牌
  private refill(): void {
    const now = Date.now();
    const elapsed = (now - this.lastRefill) / 1000;
    const newTokens = elapsed * this.refillRate;

    this.tokens = Math.min(this.maxTokens, this.tokens + newTokens);
    this.lastRefill = now;
  }

  // info 重置桶
  reset(): void {
    this.tokens = this.maxTokens;
    this.lastRefill = Date.now();
  }
}

// info 速率限制中间件
class RateLimitMiddleware {
  // info 按 keyId 存储 Token Bucket
  private buckets: Map<string, TokenBucket> = new Map();

  // info 框架无关的限流判定 — 返回是否放行与等待时间
  // info limitPerMinute 缺省或非正数表示不限制（静态网关 key 不受限）
  check(keyId: string, limitPerMinute?: number): RateLimitDecision {
    if (typeof limitPerMinute !== 'number' || limitPerMinute <= 0) {
      return { allowed: true, remaining: Number.POSITIVE_INFINITY, retryAfterSeconds: 0 };
    }

    const bucketKey = `${keyId}:${limitPerMinute}`;
    let bucket = this.buckets.get(bucketKey);
    if (!bucket) {
      bucket = new TokenBucket(limitPerMinute, limitPerMinute / 60);
      this.buckets.set(bucketKey, bucket);
    }

    if (bucket.consume()) {
      return { allowed: true, remaining: bucket.remaining(), retryAfterSeconds: 0 };
    }

    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: bucket.retryAfterSeconds(),
    };
  }

  // info Express 中间件
  middleware(req: Request, res: Response, next: NextFunction): void {
    // info 从请求中获取 keyId（由 ApiAuthMiddleware 设置）
    const keyId = (req as Request & { gatewayKeyId?: string }).gatewayKeyId;
    const rateLimit = (req as Request & { gatewayRateLimit?: number }).gatewayRateLimit || 60;

    if (!keyId) {
      next();
      return;
    }

    const decision = this.check(keyId, rateLimit);
    if (!decision.allowed) {
      const error: GatewayError = {
        status: 429,
        type: 'rate_limit',
        message: 'Rate limit exceeded. Please try again later.',
      };
      res.setHeader('Retry-After', String(decision.retryAfterSeconds));
      res.status(429).json({
        error: {
          message: error.message,
          type: 'rate_limit_error',
        },
      });
      return;
    }

    next();
  }

  // info 重置某 key 的桶（移除所有限额档位）
  reset(keyId: string): void {
    for (const [bucketKey, bucket] of this.buckets) {
      if (bucketKey.startsWith(`${keyId}:`)) {
        bucket.reset();
        this.buckets.delete(bucketKey);
      }
    }
  }
}

// info 单例导出
export const rateLimitMiddleware = new RateLimitMiddleware();
