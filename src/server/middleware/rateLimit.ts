import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { AuditLog } from '../auth/audit';
import {
  DEFAULT_SECURITY_CONFIG,
  type RateLimitRuleConfig,
  type SecurityConfig,
} from './security';

/** 限流判定结果 */
export interface RateLimitDecision {
  /** 是否放行 */
  allowed: boolean;
  /** 建议重试等待时间（毫秒） */
  retryAfterMs: number;
  /** 当前窗口剩余次数 */
  remaining: number;
  /** 判定原因 */
  reason: 'ok' | 'rate' | 'locked';
}

/** 滑动窗口限流器选项 */
export interface SlidingWindowLimiterOptions extends RateLimitRuleConfig {
  /** 是否启用，关闭时始终放行 */
  enabled?: boolean;
  /** 时间源 */
  now?: () => number;
  /** 最大键数量，避免无界增长 */
  maxKeys?: number;
}

/** 滑动窗口限流器 */
export interface SlidingWindowRateLimiter {
  /** 记录一次请求并返回判定 */
  attempt(key: string): RateLimitDecision;
  /** 记录一次业务失败，达到阈值后锁定 */
  recordFailure(key: string): RateLimitDecision;
  /** 记录一次业务成功，清除失败计数 */
  recordSuccess(key: string): void;
  /** 重置指定键或全部状态 */
  reset(key?: string): void;
  /** 当前保留的键数量 */
  size(): number;
}

/** 单键状态 */
interface LimiterEntry {
  /** 窗口内请求时间戳 */
  hits: number[];
  /** 窗口内失败时间戳 */
  failures: number[];
  /** 锁定截止时间 */
  lockedUntil: number;
}

/** 默认最大键数量 */
const DEFAULT_MAX_KEYS = 10000;

/**
 * 清理过期记录
 * @param entry 单键状态
 * @param now 当前时间
 * @param windowMs 统计窗口
 * @returns 是否可删除
 */
const pruneEntry = (
  entry: LimiterEntry,
  now: number,
  windowMs: number,
): boolean => {
  const cutoff = now - windowMs;
  while (entry.hits.length > 0 && entry.hits[0] <= cutoff) {
    entry.hits.shift();
  }
  while (entry.failures.length > 0 && entry.failures[0] <= cutoff) {
    entry.failures.shift();
  }
  if (entry.lockedUntil <= now) {
    entry.lockedUntil = 0;
  }
  return (
    entry.hits.length === 0 &&
    entry.failures.length === 0 &&
    entry.lockedUntil === 0
  );
};

/**
 * 创建滑动窗口限流器
 * @param options 选项
 * @returns 限流器
 */
export const createSlidingWindowRateLimiter = (
  options: SlidingWindowLimiterOptions,
): SlidingWindowRateLimiter => {
  const enabled = options.enabled ?? true;
  const now = options.now ?? Date.now;
  const maxKeys = Math.max(1, options.maxKeys ?? DEFAULT_MAX_KEYS);
  const windowMs = Math.max(1, options.windowMs);
  const max = Math.max(1, options.max);
  const lockMs = Math.max(1, options.lockMs);
  const maxFailures = Math.max(1, options.maxFailures);
  const entries = new Map<string, LimiterEntry>();

  /** 清理全部过期键 */
  const sweep = (current: number): void => {
    for (const [key, entry] of entries) {
      if (pruneEntry(entry, current, windowMs)) {
        entries.delete(key);
      }
    }
  };

  /** 获取键状态，必要时淘汰最旧键 */
  const getEntry = (key: string, current: number): LimiterEntry => {
    const existing = entries.get(key);
    if (existing) {
      entries.delete(key);
      entries.set(key, existing);
      return existing;
    }
    if (entries.size >= maxKeys) {
      sweep(current);
      if (entries.size >= maxKeys) {
        const oldest = entries.keys().next();
        if (!oldest.done) {
          entries.delete(oldest.value);
        }
      }
    }
    const created: LimiterEntry = {
      hits: [],
      failures: [],
      lockedUntil: 0,
    };
    entries.set(key, created);
    return created;
  };

  /** 放行结果 */
  const allowed = (remaining: number): RateLimitDecision => ({
    allowed: true,
    retryAfterMs: 0,
    remaining,
    reason: 'ok',
  });

  return {
    attempt(key: string): RateLimitDecision {
      if (!enabled) {
        return allowed(max);
      }
      const current = now();
      const entry = getEntry(key, current);
      pruneEntry(entry, current, windowMs);
      if (entry.lockedUntil > current) {
        return {
          allowed: false,
          retryAfterMs: entry.lockedUntil - current,
          remaining: 0,
          reason: 'locked',
        };
      }
      if (entry.hits.length >= max) {
        return {
          allowed: false,
          retryAfterMs: entry.hits[0] + windowMs - current,
          remaining: 0,
          reason: 'rate',
        };
      }
      entry.hits.push(current);
      return allowed(max - entry.hits.length);
    },

    recordFailure(key: string): RateLimitDecision {
      if (!enabled) {
        return allowed(maxFailures);
      }
      const current = now();
      const entry = getEntry(key, current);
      pruneEntry(entry, current, windowMs);
      entry.failures.push(current);
      if (entry.failures.length >= maxFailures) {
        entry.failures = [];
        entry.lockedUntil = current + lockMs;
        return {
          allowed: false,
          retryAfterMs: lockMs,
          remaining: 0,
          reason: 'locked',
        };
      }
      return allowed(maxFailures - entry.failures.length);
    },

    recordSuccess(key: string): void {
      if (!enabled) {
        return;
      }
      const entry = entries.get(key);
      if (!entry) {
        return;
      }
      entry.failures = [];
      entry.lockedUntil = 0;
      pruneEntry(entry, now(), windowMs);
    },

    reset(key?: string): void {
      if (key === undefined) {
        entries.clear();
        return;
      }
      entries.delete(key);
    },

    size(): number {
      sweep(now());
      return entries.size;
    },
  };
};

/** 限流作用域 */
export type RateLimitScope = 'login' | 'pairing' | 'mdxp';

/** 安全运行时 */
export interface SecurityRuntime {
  /** 安全配置 */
  config: SecurityConfig;
  /** 登录限流器 */
  login: SlidingWindowRateLimiter;
  /** 配对限流器 */
  pairing: SlidingWindowRateLimiter;
  /** MDXP 限流器 */
  mdxp: SlidingWindowRateLimiter;
  /** 审计日志 */
  audit: AuditLog | null;
}

/** 安全运行时选项 */
export interface SecurityRuntimeOptions {
  /** 安全配置 */
  config?: SecurityConfig;
  /** 审计日志 */
  audit?: AuditLog | null;
  /** 时间源 */
  now?: () => number;
}

/**
 * 创建安全运行时
 * @param options 选项
 * @returns 安全运行时
 */
export const createSecurityRuntime = (
  options: SecurityRuntimeOptions = {},
): SecurityRuntime => {
  const config = options.config ?? DEFAULT_SECURITY_CONFIG;
  const enabled = config.rateLimit.enabled;
  return {
    config,
    login: createSlidingWindowRateLimiter({
      ...config.rateLimit.login,
      enabled,
      now: options.now,
    }),
    pairing: createSlidingWindowRateLimiter({
      ...config.rateLimit.pairing,
      enabled,
      now: options.now,
    }),
    mdxp: createSlidingWindowRateLimiter({
      ...config.rateLimit.mdxp,
      enabled,
      now: options.now,
    }),
    audit: options.audit ?? null,
  };
};

/** 限流状态在响应中的键 */
const RATE_LIMIT_STATE_KEY = 'rateLimitState';

/** 限流状态 */
interface RateLimitState {
  /** 限流器 */
  limiter: SlidingWindowRateLimiter;
  /** 当前键 */
  key: string;
  /** 作用域 */
  scope: RateLimitScope;
}

/** 限流中间件选项 */
export interface RateLimitMiddlewareOptions {
  /** 限流器 */
  limiter: SlidingWindowRateLimiter;
  /** 作用域 */
  scope: RateLimitScope;
  /** 审计日志 */
  audit?: AuditLog | null;
  /** 键生成器，默认使用客户端地址 */
  keyGenerator?: (req: Request) => string;
}

/**
 * 生成默认限流键
 * @param req 请求
 * @returns 键
 */
const defaultKey = (req: Request): string => {
  return req.ip ?? req.socket.remoteAddress ?? 'unknown';
};

/**
 * 记录限流拒绝审计
 * @param audit 审计日志
 * @param req 请求
 * @param scope 作用域
 * @param decision 判定结果
 */
const auditRateLimit = (
  audit: AuditLog | null | undefined,
  req: Request,
  scope: RateLimitScope,
  decision: RateLimitDecision,
): void => {
  if (!audit) {
    return;
  }
  void audit
    .append({
      action: 'permission.denied',
      outcome: 'failure',
      principal: null,
      ip: req.ip ?? '',
      userAgent: req.header('user-agent') ?? '',
      target: `rate-limit:${scope}`,
      detail: {
        method: req.method,
        path: req.path,
        reason: decision.reason,
        retryAfterMs: decision.retryAfterMs,
      },
    })
    .catch(() => undefined);
};

/**
 * 创建限流中间件
 * @param options 选项
 * @returns Express 中间件
 */
export const createRateLimitMiddleware = (
  options: RateLimitMiddlewareOptions,
): RequestHandler => {
  const keyGenerator = options.keyGenerator ?? defaultKey;
  return (req: Request, res: Response, next: NextFunction): void => {
    const key = keyGenerator(req);
    const state: RateLimitState = {
      limiter: options.limiter,
      key,
      scope: options.scope,
    };
    res.locals[RATE_LIMIT_STATE_KEY] = state;
    const decision = options.limiter.attempt(key);
    if (decision.allowed) {
      next();
      return;
    }
    res.setHeader(
      'Retry-After',
      String(Math.max(1, Math.ceil(decision.retryAfterMs / 1000))),
    );
    auditRateLimit(options.audit, req, options.scope, decision);
    res.status(429).json({
      error: {
        code:
          decision.reason === 'locked'
            ? 'RATE_LIMITED_LOCKED'
            : 'RATE_LIMITED',
        message:
          decision.reason === 'locked'
            ? '失败次数过多，已临时锁定，请稍后重试'
            : '请求过于频繁，请稍后重试',
      },
    });
  };
};

/**
 * 读取当前请求的限流状态
 * @param res 响应
 * @returns 限流状态或 null
 */
const readRateLimitState = (res: Response): RateLimitState | null => {
  const value = res.locals[RATE_LIMIT_STATE_KEY];
  if (!value || typeof value !== 'object') {
    return null;
  }
  return value as RateLimitState;
};

/**
 * 记录当前请求的业务失败
 * @param res 响应
 */
export const recordRateLimitFailure = (res: Response): void => {
  const state = readRateLimitState(res);
  if (!state) {
    return;
  }
  state.limiter.recordFailure(state.key);
};

/**
 * 记录当前请求的业务成功
 * @param res 响应
 */
export const recordRateLimitSuccess = (res: Response): void => {
  const state = readRateLimitState(res);
  if (!state) {
    return;
  }
  state.limiter.recordSuccess(state.key);
};
