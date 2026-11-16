import type { JsonWebKey } from 'node:crypto';
import { OidcError, type FetchJson } from './discovery';

/** 公钥集合 */
export interface JwksDocument {
  /** 公钥列表 */
  keys: JsonWebKey[];
}

/** JWKS 缓存选项 */
export interface JwksCacheOptions {
  /** JSON 拉取函数 */
  fetchJson: FetchJson;
  /** JWKS 地址 */
  jwksUri: string;
  /** 缓存时长 */
  ttlMs?: number;
  /** 最短刷新间隔，避免未知 kid 触发风暴 */
  minRefreshMs?: number;
  /** 时间源 */
  now?: () => number;
}

/** JWKS 缓存 */
export interface JwksCache {
  /** 按 kid 与算法获取公钥 */
  get(kid: string, alg: string): Promise<JsonWebKey>;
  /** 清空缓存 */
  clear(): void;
}

/** 默认缓存 10 分钟 */
const DEFAULT_TTL_MS = 10 * 60 * 1000;
/** 默认最短刷新 30 秒 */
const DEFAULT_MIN_REFRESH_MS = 30 * 1000;

/**
 * 解析 JWKS 文档
 * @param raw 原始响应
 * @returns 公钥集合
 */
export const parseJwks = (raw: unknown): JwksDocument => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new OidcError('OIDC_JWKS_INVALID', 'OIDC 公钥文档格式非法');
  }
  const keys = (raw as { keys?: unknown }).keys;
  if (!Array.isArray(keys) || keys.length === 0) {
    throw new OidcError('OIDC_JWKS_INVALID', 'OIDC 公钥文档缺少密钥');
  }
  return {
    keys: keys.filter(
      (item): item is JsonWebKey =>
        Boolean(item) && typeof item === 'object' && !Array.isArray(item),
    ),
  };
};

/**
 * 判断公钥是否匹配
 * @param key 公钥
 * @param kid 密钥标识
 * @param alg 签名算法
 * @returns 是否匹配
 */
const keyMatches = (key: JsonWebKey, kid: string, alg: string): boolean => {
  const keyId = typeof key.kid === 'string' ? key.kid : '';
  if (kid && keyId !== kid) {
    return false;
  }
  const keyAlg = typeof key.alg === 'string' ? key.alg : '';
  if (keyAlg && alg && keyAlg !== alg) {
    return false;
  }
  return typeof key.kty === 'string';
};

/**
 * 创建 JWKS 缓存
 * @param options 选项
 * @returns JWKS 缓存
 */
export const createJwksCache = (options: JwksCacheOptions): JwksCache => {
  const now = options.now ?? Date.now;
  const ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;
  const minRefreshMs = options.minRefreshMs ?? DEFAULT_MIN_REFRESH_MS;
  let cached: { document: JwksDocument; fetchedAt: number } | null = null;
  let inflight: Promise<JwksDocument> | null = null;

  /** 拉取公钥集合 */
  const refresh = (): Promise<JwksDocument> => {
    if (inflight) {
      return inflight;
    }
    inflight = options
      .fetchJson(options.jwksUri)
      .then((raw) => {
        const document = parseJwks(raw);
        cached = { document, fetchedAt: now() };
        return document;
      })
      .finally(() => {
        inflight = null;
      });
    return inflight;
  };

  /** 查找公钥 */
  const pick = (document: JwksDocument, kid: string, alg: string) =>
    document.keys.find((key) => keyMatches(key, kid, alg)) ?? null;

  return {
    async get(kid: string, alg: string): Promise<JsonWebKey> {
      if (cached && now() - cached.fetchedAt < ttlMs) {
        const found = pick(cached.document, kid, alg);
        if (found) {
          return found;
        }
      }
      if (
        !cached ||
        now() - cached.fetchedAt >= ttlMs ||
        now() - cached.fetchedAt >= minRefreshMs
      ) {
        const document = await refresh();
        const found = pick(document, kid, alg);
        if (found) {
          return found;
        }
      }
      throw new OidcError('OIDC_JWKS_KEY_NOT_FOUND', 'OIDC 公钥不存在');
    },
    clear(): void {
      cached = null;
      inflight = null;
    },
  };
};
