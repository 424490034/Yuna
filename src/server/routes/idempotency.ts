import { createHash } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { HttpError } from '../core/errors';
import { readPrincipal } from '../middleware/auth';

/** 缓存响应 */
export interface CachedTaskResponse {
  /** HTTP 状态码 */
  status: number;
  /** 响应体 */
  body: unknown;
}

/** 缓存条目 */
interface CacheEntry extends CachedTaskResponse {
  /** 请求指纹 */
  fingerprint: string;
  /** 过期时间 */
  expiresAt: number;
}

/** 幂等缓存选项 */
export interface IdempotencyCacheOptions {
  /** 有效期（毫秒） */
  ttlMs: number;
  /** 最大条目数 */
  maxEntries: number;
  /** 时间源 */
  now?: () => number;
}

/** 幂等缓存 */
export interface TaskIdempotencyCache {
  /** 读取缓存 */
  get(key: string, fingerprint: string): CachedTaskResponse | 'conflict' | null;
  /** 写入缓存 */
  set(key: string, fingerprint: string, value: CachedTaskResponse): void;
  /** 清空缓存 */
  clear(): void;
}

/** 最大幂等键长度 */
const MAX_KEY_LENGTH = 128;

/**
 * 创建固定容量、带过期的幂等缓存
 * @param options 缓存选项
 * @returns 幂等缓存
 */
export const createTaskIdempotencyCache = (
  options: IdempotencyCacheOptions,
): TaskIdempotencyCache => {
  const entries = new Map<string, CacheEntry>();
  const now = options.now ?? Date.now;

  /**
   * 清理过期条目
   * @param current 当前时间
   */
  const cleanup = (current: number): void => {
    for (const [key, entry] of entries) {
      if (entry.expiresAt <= current) {
        entries.delete(key);
      }
    }
  };

  return {
    get(key, fingerprint) {
      const current = now();
      const entry = entries.get(key);
      if (!entry || entry.expiresAt <= current) {
        if (entry) {
          entries.delete(key);
        }
        return null;
      }
      if (entry.fingerprint !== fingerprint) {
        return 'conflict';
      }
      return { status: entry.status, body: entry.body };
    },

    set(key, fingerprint, value) {
      const current = now();
      cleanup(current);
      entries.set(key, {
        ...value,
        fingerprint,
        expiresAt: current + options.ttlMs,
      });
      while (entries.size > options.maxEntries) {
        const oldest = entries.keys().next().value;
        if (oldest === undefined) {
          break;
        }
        entries.delete(oldest);
      }
    },

    clear() {
      entries.clear();
    },
  };
};

/**
 * 稳定序列化请求体，作为幂等请求指纹
 * @param value 原始值
 * @returns 稳定字符串
 */
export const stableStringify = (value: unknown): string => {
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  }
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
};

/**
 * 创建幂等中间件
 * @param cache 幂等缓存
 * @param fingerprint 请求指纹函数
 * @returns Express 中间件
 */
export const createIdempotencyMiddleware = (
  cache: TaskIdempotencyCache,
  fingerprint: (req: Request) => string,
) => {
  return (req: Request, res: Response, next: NextFunction): void => {
    const raw = req.get('idempotency-key')?.trim();
    if (!raw) {
      next();
      return;
    }
    if (raw.length > MAX_KEY_LENGTH) {
      throw new HttpError(
        400,
        'INVALID_IDEMPOTENCY_KEY',
        'Idempotency-Key 长度超出限制',
      );
    }
    const principalId = readPrincipal(res)?.id ?? 'anonymous';
    const key = `${principalId}:${raw}`;
    const requestFingerprint = fingerprint(req);
    const cached = cache.get(key, requestFingerprint);
    if (cached === 'conflict') {
      throw new HttpError(
        409,
        'IDEMPOTENCY_CONFLICT',
        '相同 Idempotency-Key 对应了不同请求内容',
      );
    }
    if (cached) {
      res.status(cached.status).json(cached.body);
      return;
    }
    const originalJson = res.json.bind(res);
    res.json = ((body: unknown) => {
      if (res.statusCode >= 200 && res.statusCode < 300) {
        cache.set(key, requestFingerprint, { status: res.statusCode, body });
      }
      return originalJson(body);
    }) as typeof res.json;
    next();
  };
};

/**
 * 创建创建任务幂等中间件
 * @param cache 幂等缓存
 * @returns Express 中间件
 */
export const createTaskIdempotencyMiddleware = (
  cache: TaskIdempotencyCache,
) =>
  createIdempotencyMiddleware(cache, (req) =>
    stableStringify(req.body ?? null),
  );

/**
 * 创建原始种子上传幂等中间件
 * 指纹由请求体二进制摘要和查询元数据组成，避免序列化大体积 JSON
 * @param cache 幂等缓存
 * @returns Express 中间件
 */
export const createTorrentUploadIdempotencyMiddleware = (
  cache: TaskIdempotencyCache,
) =>
  createIdempotencyMiddleware(cache, (req) => {
    const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    const digest = createHash('sha256').update(body).digest('hex');
    return `${digest}:${stableStringify({
      dir: req.query.dir ?? null,
      paused: req.query.paused ?? null,
      options: req.query.options ?? null,
      name: req.query.name ?? null,
    })}`;
  });
