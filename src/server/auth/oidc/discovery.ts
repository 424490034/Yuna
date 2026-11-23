/** OIDC 发现文档 */
export interface OidcDiscovery {
  /** 签发方 */
  issuer: string;
  /** 授权端点 */
  authorizationEndpoint: string;
  /** 令牌端点 */
  tokenEndpoint: string;
  /** JWKS 地址 */
  jwksUri: string;
  /** 用户信息端点 */
  userinfoEndpoint: string;
  /** 登出端点 */
  endSessionEndpoint: string;
  /** 令牌撤销端点 */
  revocationEndpoint: string;
}

/** JSON 拉取函数 */
export type FetchJson = (url: string) => Promise<unknown>;

/** OIDC 错误 */
export class OidcError extends Error {
  /** 错误码 */
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'OidcError';
    this.code = code;
  }
}

/** 发现缓存选项 */
export interface DiscoveryCacheOptions {
  /** JSON 拉取函数 */
  fetchJson: FetchJson;
  /** 签发方 */
  issuer: string;
  /** 缓存时长 */
  ttlMs?: number;
  /** 时间源 */
  now?: () => number;
}

/** 发现缓存 */
export interface DiscoveryCache {
  /** 获取发现文档 */
  get(): Promise<OidcDiscovery>;
  /** 清空缓存 */
  clear(): void;
}

/** 默认缓存 10 分钟 */
const DEFAULT_TTL_MS = 10 * 60 * 1000;

/**
 * 读取字符串字段
 * @param record 原始对象
 * @param key 字段名
 * @returns 字符串或空字符串
 */
const readString = (record: Record<string, unknown>, key: string): string =>
  typeof record[key] === 'string' ? (record[key] as string) : '';

/**
 * 解析发现文档
 * @param raw 原始响应
 * @param issuer 期望签发方
 * @returns 发现文档
 */
export const parseDiscovery = (
  raw: unknown,
  issuer: string,
): OidcDiscovery => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new OidcError('OIDC_DISCOVERY_INVALID', 'OIDC 发现文档格式非法');
  }
  const record = raw as Record<string, unknown>;
  const actualIssuer = readString(record, 'issuer').replace(/\/+$/, '');
  if (!actualIssuer || actualIssuer !== issuer.replace(/\/+$/, '')) {
    throw new OidcError('OIDC_ISSUER_MISMATCH', 'OIDC 发现文档签发方不匹配');
  }
  const authorizationEndpoint = readString(record, 'authorization_endpoint');
  const tokenEndpoint = readString(record, 'token_endpoint');
  const jwksUri = readString(record, 'jwks_uri');
  if (!authorizationEndpoint || !tokenEndpoint || !jwksUri) {
    throw new OidcError('OIDC_DISCOVERY_INVALID', 'OIDC 发现文档缺少必要端点');
  }
  return {
    issuer: actualIssuer,
    authorizationEndpoint,
    tokenEndpoint,
    jwksUri,
    userinfoEndpoint: readString(record, 'userinfo_endpoint'),
    endSessionEndpoint: readString(record, 'end_session_endpoint'),
    revocationEndpoint: readString(record, 'revocation_endpoint'),
  };
};

/**
 * 创建发现文档缓存
 * @param options 选项
 * @returns 发现缓存
 */
export const createDiscoveryCache = (
  options: DiscoveryCacheOptions,
): DiscoveryCache => {
  const now = options.now ?? Date.now;
  const ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;
  const url = `${options.issuer.replace(/\/+$/, '')}/.well-known/openid-configuration`;
  let cached: { document: OidcDiscovery; fetchedAt: number } | null = null;
  let inflight: Promise<OidcDiscovery> | null = null;

  return {
    get(): Promise<OidcDiscovery> {
      if (cached && now() - cached.fetchedAt < ttlMs) {
        return Promise.resolve(cached.document);
      }
      if (inflight) {
        return inflight;
      }
      inflight = options
        .fetchJson(url)
        .then((raw) => {
          const document = parseDiscovery(raw, options.issuer);
          cached = { document, fetchedAt: now() };
          return document;
        })
        .finally(() => {
          inflight = null;
        });
      return inflight;
    },
    clear(): void {
      cached = null;
    },
  };
};

/**
 * 创建基于全局 fetch 的 JSON 拉取函数
 * @param fetchImpl fetch 实现
 * @param timeoutMs 超时
 * @returns 拉取函数
 */
export const createFetchJson = (
  fetchImpl: typeof fetch,
  timeoutMs: number,
): FetchJson => {
  return async (url: string): Promise<unknown> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    timer.unref?.();
    try {
      const response = await fetchImpl(url, {
        method: 'GET',
        headers: { accept: 'application/json' },
        signal: controller.signal,
      });
      if (!response.ok) {
        throw new OidcError(
          'OIDC_HTTP_ERROR',
          `OIDC 请求失败：HTTP ${response.status}`,
        );
      }
      return (await response.json()) as unknown;
    } catch (error) {
      if (error instanceof OidcError) {
        throw error;
      }
      throw new OidcError('OIDC_NETWORK_ERROR', 'OIDC 服务不可达');
    } finally {
      clearTimeout(timer);
    }
  };
};
