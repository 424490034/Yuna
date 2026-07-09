import type { Request, Response, NextFunction } from 'express';
import type { GatewayError } from './types';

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

  // info Express 中间件
  middleware(req: Request, res: Response, next: NextFunction): void {
    // info 从请求中获取 keyId（由 ApiAuthMiddleware 设置）
    const keyId = (req as Request & { gatewayKeyId?: string }).gatewayKeyId;
    const rateLimit = (req as Request & { gatewayRateLimit?: number }).gatewayRateLimit || 60;

    if (!keyId) {
      next();
      return;
    }

    // info 获取或创建 Token Bucket
    let bucket = this.buckets.get(keyId);
    if (!bucket) {
      bucket = new TokenBucket(rateLimit, rateLimit / 60);
      this.buckets.set(keyId, bucket);
    }

    if (!bucket.consume()) {
      const error: GatewayError = {
        status: 429,
        type: 'rate_limit',
        message: 'Rate limit exceeded. Please try again later.',
      };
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

  // info 重置某 key 的桶
  reset(keyId: string): void {
    const bucket = this.buckets.get(keyId);
    if (bucket) {
      bucket.reset();
    }
  }
}

// info 单例导出
export const rateLimitMiddleware = new RateLimitMiddleware();