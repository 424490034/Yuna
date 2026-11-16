import { createHash } from 'node:crypto';
import { readClaimString, readClaimStringArray } from '../claims';
import type { OidcConfig } from '../config';
import type { IdentityProvider } from '../principal';
import { createLoginStateStore, type LoginStateStore } from '../session/loginState';
import {
  createDiscoveryCache,
  createFetchJson,
  OidcError,
  type DiscoveryCache,
  type FetchJson,
  type OidcDiscovery,
} from './discovery';
import { verifyIdToken, type IdTokenClaims } from './idToken';
import { createJwksCache, type JwksCache } from './jwks';

/** OIDC 登录身份 */
export interface OidcIdentity {
  /** 身份提供方 */
  provider: IdentityProvider;
  /** 外部主体 */
  subject: string;
  /** 登录名 */
  username: string;
  /** 展示名 */
  displayName: string;
  /** 邮箱 */
  email: string;
  /** 分组 */
  groups: string[];
}

/** 授权请求结果 */
export interface OidcAuthorizationRequest {
  /** 跳转地址 */
  url: string;
  /** 防伪状态 */
  state: string;
  /** 随机数 */
  nonce: string;
}

/** 回调结果 */
export interface OidcCallbackResult {
  /** 登录身份 */
  identity: OidcIdentity;
  /** ID Token，用于登出提示 */
  idToken: string;
  /** 登录后返回路径 */
  returnTo: string;
}

/** 令牌端点响应 */
interface TokenResponse {
  /** 访问令牌 */
  accessToken: string;
  /** ID Token */
  idToken: string;
}

/** OIDC 提供方 */
export interface OidcProvider {
  /** 创建授权请求 */
  authorizationRequest(input: {
    returnTo?: string;
  }): Promise<OidcAuthorizationRequest>;
  /** 处理回调 */
  handleCallback(input: {
    code?: string;
    state?: string;
    error?: string;
  }): Promise<OidcCallbackResult>;
  /** 生成登出地址 */
  logoutUrl(idToken: string): Promise<string>;
  /** 获取发现文档 */
  discovery(): Promise<OidcDiscovery>;
}

/** 创建 OIDC 提供方选项 */
export interface CreateOidcProviderOptions {
  /** OIDC 配置 */
  config: OidcConfig;
  /** fetch 实现 */
  fetchImpl?: typeof fetch;
  /** 时间源 */
  now?: () => number;
  /** 登录状态存储 */
  loginStates?: LoginStateStore;
  /** JSON 拉取函数 */
  fetchJson?: FetchJson;
}

/**
 * 生成 PKCE 校验码
 * @param verifier 校验因子
 * @returns S256 校验码
 */
export const createCodeChallenge = (verifier: string): string =>
  createHash('sha256').update(verifier, 'utf8').digest('base64url');

/**
 * 解析令牌响应
 * @param raw 原始响应
 * @returns 令牌
 */
const parseTokenResponse = (raw: unknown): TokenResponse => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new OidcError('OIDC_TOKEN_INVALID', 'OIDC 令牌响应格式非法');
  }
  const record = raw as Record<string, unknown>;
  const accessToken =
    typeof record.access_token === 'string' ? record.access_token : '';
  const idToken = typeof record.id_token === 'string' ? record.id_token : '';
  if (!idToken) {
    throw new OidcError('OIDC_TOKEN_INVALID', 'OIDC 令牌响应缺少 ID Token');
  }
  return { accessToken, idToken };
};

/**
 * 读取用户信息响应
 * @param raw 原始响应
 * @returns 声明集合
 */
const parseUserInfo = (raw: unknown): Record<string, unknown> => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  return raw as Record<string, unknown>;
};

/**
 * 创建 OIDC 提供方
 * @param options 选项
 * @returns OIDC 提供方
 */
export const createOidcProvider = (
  options: CreateOidcProviderOptions,
): OidcProvider => {
  const config = options.config;
  const now = options.now ?? Date.now;
  const fetchImpl = options.fetchImpl ?? fetch;
  const fetchJson = options.fetchJson ?? createFetchJson(fetchImpl, config.timeoutMs);
  const loginStates = options.loginStates ?? createLoginStateStore(now);
  const discoveryCache: DiscoveryCache = createDiscoveryCache({
    fetchJson,
    issuer: config.issuer,
    now,
  });
  let jwksCache: JwksCache | null = null;
  let jwksUri = '';

  /** 带超时的请求 */
  const request = async (
    url: string,
    init: RequestInit,
  ): Promise<Response> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), config.timeoutMs);
    timer.unref?.();
    try {
      return await fetchImpl(url, { ...init, signal: controller.signal });
    } catch (error) {
      if (error instanceof OidcError) {
        throw error;
      }
      throw new OidcError('OIDC_NETWORK_ERROR', 'OIDC 服务不可达');
    } finally {
      clearTimeout(timer);
    }
  };

  /** 确保 JWKS 缓存对应最新地址 */
  const ensureJwks = (document: OidcDiscovery): JwksCache => {
    if (!jwksCache || jwksUri !== document.jwksUri) {
      jwksUri = document.jwksUri;
      jwksCache = createJwksCache({ fetchJson, jwksUri, now });
    }
    return jwksCache;
  };

  /** 交换授权码 */
  const exchangeCode = async (
    code: string,
    redirectUri: string,
    codeVerifier: string,
    document: OidcDiscovery,
  ): Promise<TokenResponse> => {
    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
      client_id: config.clientId,
      code_verifier: codeVerifier,
    });
    if (config.clientSecret) {
      body.set('client_secret', config.clientSecret);
    }
    const response = await request(document.tokenEndpoint, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        accept: 'application/json',
      },
      body: body.toString(),
    });
    if (!response.ok) {
      throw new OidcError(
        'OIDC_TOKEN_HTTP_ERROR',
        `OIDC 令牌交换失败：HTTP ${response.status}`,
      );
    }
    return parseTokenResponse(await response.json());
  };

  /** 拉取用户信息 */
  const fetchUserInfo = async (
    accessToken: string,
    document: OidcDiscovery,
  ): Promise<Record<string, unknown>> => {
    if (!accessToken || !document.userinfoEndpoint) {
      return {};
    }
    try {
      const response = await request(document.userinfoEndpoint, {
        method: 'GET',
        headers: {
          authorization: `Bearer ${accessToken}`,
          accept: 'application/json',
        },
      });
      if (!response.ok) {
        return {};
      }
      return parseUserInfo(await response.json());
    } catch {
      return {};
    }
  };

  /** 构建身份 */
  const buildIdentity = (
    claims: IdTokenClaims,
    userInfo: Record<string, unknown>,
  ): OidcIdentity => {
    const merged: Record<string, unknown> = { ...userInfo, ...claims };
    if (
      userInfo.sub !== undefined &&
      typeof userInfo.sub === 'string' &&
      userInfo.sub !== claims.sub
    ) {
      throw new OidcError('OIDC_USERINFO_SUBJECT', '用户信息主体不匹配');
    }
    const username =
      readClaimString(merged, config.usernameClaim) ||
      readClaimString(merged, 'email') ||
      claims.sub;
    return {
      provider: 'oidc',
      subject: claims.sub,
      username,
      displayName: readClaimString(merged, config.displayNameClaim) || username,
      email: readClaimString(merged, config.emailClaim),
      groups: readClaimStringArray(merged, config.roleClaim),
    };
  };

  return {
    async authorizationRequest(input: {
      returnTo?: string;
    }): Promise<OidcAuthorizationRequest> {
      const document = await discoveryCache.get();
      const state = loginStates.create({
        redirectUri: config.redirectUri,
        returnTo: input.returnTo,
      });
      const scopes = config.scopes.includes('openid')
        ? config.scopes
        : ['openid', ...config.scopes];
      const url = new URL(document.authorizationEndpoint);
      url.searchParams.set('response_type', 'code');
      url.searchParams.set('client_id', config.clientId);
      url.searchParams.set('redirect_uri', config.redirectUri);
      url.searchParams.set('scope', scopes.join(' '));
      url.searchParams.set('state', state.state);
      url.searchParams.set('nonce', state.nonce);
      url.searchParams.set('code_challenge', createCodeChallenge(state.codeVerifier));
      url.searchParams.set('code_challenge_method', 'S256');
      return { url: url.toString(), state: state.state, nonce: state.nonce };
    },
    async handleCallback(input: {
      code?: string;
      state?: string;
      error?: string;
    }): Promise<OidcCallbackResult> {
      if (input.error) {
        throw new OidcError('OIDC_CALLBACK_ERROR', 'OIDC 授权失败或被拒绝');
      }
      const state = loginStates.consume(input.state ?? '');
      if (!state) {
        throw new OidcError('OIDC_STATE_INVALID', 'OIDC 登录状态无效或已过期');
      }
      if (!input.code) {
        throw new OidcError('OIDC_CODE_MISSING', 'OIDC 回调缺少授权码');
      }
      const document = await discoveryCache.get();
      const tokens = await exchangeCode(
        input.code,
        state.redirectUri,
        state.codeVerifier,
        document,
      );
      const verified = await verifyIdToken({
        token: tokens.idToken,
        getKey: (kid, alg) => ensureJwks(document).get(kid, alg),
        issuer: config.issuer,
        clientId: config.clientId,
        nonce: state.nonce,
        now: now(),
        clockSkewMs: config.clockSkewMs,
      });
      const userInfo = await fetchUserInfo(tokens.accessToken, document);
      return {
        identity: buildIdentity(verified.claims, userInfo),
        idToken: tokens.idToken,
        returnTo: state.returnTo,
      };
    },
    async logoutUrl(idToken: string): Promise<string> {
      const document = await discoveryCache.get();
      if (!document.endSessionEndpoint) {
        return config.postLogoutRedirectUri || '/';
      }
      const url = new URL(document.endSessionEndpoint);
      if (idToken) {
        url.searchParams.set('id_token_hint', idToken);
      }
      if (config.postLogoutRedirectUri) {
        url.searchParams.set(
          'post_logout_redirect_uri',
          config.postLogoutRedirectUri,
        );
      }
      if (config.clientId) {
        url.searchParams.set('client_id', config.clientId);
      }
      return url.toString();
    },
    discovery(): Promise<OidcDiscovery> {
      return discoveryCache.get();
    },
  };
};
