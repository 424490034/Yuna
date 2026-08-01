// info 后端同步操作限流器
// info 基于令牌桶算法，防止单个操作被过度调用

import { aiLogger } from '../../../../logger';
import { SyncError, SyncErrorCode } from './errorHandler';

// info 限流配置
export interface RateLimitConfig {
  // info 最大令牌数
  maxTokens: number;
  // info 每秒令牌补充速率
  refillRate: number;
  // info 每次操作消耗的令牌数
  tokensPerOperation: number;
}

// info 限流桶状态
interface TokenBucket {
  // info 当前令牌数
  tokens: number;
  // info 上次补充时间
  lastRefill: number;
}

// info 默认限流配置
const DEFAULT_LIMIT: RateLimitConfig = {
  maxTokens: 30,
  refillRate: 10, // info 每秒补充 10 个令牌
  tokensPerOperation: 1,
};

// info 限流器
export class SyncRateLimiter {
  // info 各操作的令牌桶
  private buckets: Map<string, TokenBucket> = new Map();
  // info 限流配置
  private configs: Map<string, RateLimitConfig> = new Map();

  // info 注册操作的限流配置
  register(operation: string, config?: Partial<RateLimitConfig>): void {
    this.configs.set(operation, {
      ...DEFAULT_LIMIT,
      ...config,
    });
  }

  // info 获取操作配置
  private getConfig(operation: string): RateLimitConfig {
    return this.configs.get(operation) ?? DEFAULT_LIMIT;
  }

  // info 尝试获取令牌
  async tryAcquire(operation: string, tokens?: number): Promise<boolean> {
    const config = this.getConfig(operation);
    const requiredTokens = tokens ?? config.tokensPerOperation;

    // info 获取或创建令牌桶
    let bucket = this.buckets.get(operation);
    if (!bucket) {
      bucket = {
        tokens: config.maxTokens,
        lastRefill: Date.now(),
      };
      this.buckets.set(operation, bucket);
    }

    // info 补充令牌
    const now = Date.now();
    const elapsed = (now - bucket.lastRefill) / 1000; // info 转换为秒
    const refill = elapsed * config.refillRate;
    bucket.tokens = Math.min(config.maxTokens, bucket.tokens + refill);
    bucket.lastRefill = now;

    // info 检查是否有足够令牌
    if (bucket.tokens >= requiredTokens) {
      bucket.tokens -= requiredTokens;
      return true;
    }

    return false;
  }

  // info 带限流的操作执行
  async executeWithLimit<T>(
    operation: string,
    fn: () => Promise<T>,
    tokens?: number,
  ): Promise<T> {
    const acquired = await this.tryAcquire(operation, tokens);
    if (!acquired) {
      aiLogger.warn(`[RateLimiter] 操作 "${operation}" 被限流`);
      throw new SyncError(
        SyncErrorCode.RATE_LIMITED,
        `操作 "${operation}" 请求过于频繁，请稍后重试`,
        { httpStatus: 429 },
      );
    }

    return fn();
  }

  // info 获取当前令牌数
  getAvailableTokens(operation: string): number {
    const bucket = this.buckets.get(operation);
    if (!bucket) {
      return this.getConfig(operation).maxTokens;
    }
    return Math.floor(bucket.tokens);
  }

  // info 重置所有限流桶
  reset(): void {
    this.buckets.clear();
  }

  // info 重置特定操作的限流桶
  resetOperation(operation: string): void {
    this.buckets.delete(operation);
  }
}

// info 全局限流器单例
export const syncRateLimiter = new SyncRateLimiter();

// info 默认注册常用操作的限流配置
syncRateLimiter.register('draft:save', { maxTokens: 20, refillRate: 5 });
syncRateLimiter.register('draft:load', { maxTokens: 50, refillRate: 20 });
syncRateLimiter.register('quickPhrase:create', { maxTokens: 10, refillRate: 3 });
syncRateLimiter.register('quickPhrase:update', { maxTokens: 10, refillRate: 3 });
syncRateLimiter.register('message:edit', { maxTokens: 15, refillRate: 5 });
syncRateLimiter.register('message:fork', { maxTokens: 10, refillRate: 3 });