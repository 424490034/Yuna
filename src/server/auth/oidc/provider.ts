import { createHash } from 'node:crypto';
import { createLoginStateStore } from '../session/loginState';
import {
  createDiscoveryCache,
  createFetchJson,
  OidcError,
  type DiscoveryCache,
  type OidcDiscovery,
} from './discovery';
import { buildIdentity, buildIdentityFromUserInfo } from './identity';
import { verifyIdToken, type IdTokenClaims } from './idToken';
import { createJwksCache, type JwksCache } from './jwks';
import {
  exchangeAuthorizationCode,
  exchangeRefreshToken,
  revokeRefreshToken,
  type OidcHttpRequest,
} from './tokenExchange';
import { createOidcFetch, toOidcTlsOptions as buildTlsOptions } from './tlsFetch';
import { createUserInfoFetcher } from './userInfo';
import type {
  CreateOidcProviderOptions,
  OidcAuthorizationRequest,
  OidcCallbackResult,
  OidcProvider,
  OidcRefreshResult,
} from './types';

export type { OidcIdentity } from './identity';
export type {
  CreateOidcProviderOptions,
  OidcAuthorizationRequest,
  OidcCallbackResult,
  OidcProvider,
  OidcRefreshResult,
} from './types';

/**
 * 生成 PKCE 校验码
 * @param verifier 校验因子
 * @returns S256 校验码
 */
export const createCodeChallenge = (verifier: string): string =>
  createHash('sha256').update(verifier, 'utf8').digest('base64url');

export { toOidcTlsOptions } from './tlsFetch';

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
  const tlsOptions = options.fetchImpl ? null : buildTlsOptions(config);
  const fetchImpl =
    options.fetchImpl ??
    (tlsOptions ? createOidcFetch(tlsOptions) : fetch);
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
  const request: OidcHttpRequest = async (url, init) => {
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

  /** 拉取用户信息 */
  const fetchUserInfo = createUserInfoFetcher(request);

  /** 校验 ID Token */
  const verifyToken = async (
    token: string,
    document: OidcDiscovery,
    nonce?: string,
  ): Promise<IdTokenClaims> => {
    const verified = await verifyIdToken({
      token,
      getKey: (kid, alg) => ensureJwks(document).get(kid, alg),
      issuer: config.issuer,
      clientId: config.clientId,
      nonce,
      now: now(),
      clockSkewMs: config.clockSkewMs,
    });
    return verified.claims;
  };

  const exchangeContext = { config, now, request };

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
      const tokens = await exchangeAuthorizationCode(exchangeContext, {
        code: input.code,
        redirectUri: state.redirectUri,
        codeVerifier: state.codeVerifier,
        tokenEndpoint: document.tokenEndpoint,
      });
      const claims = await verifyToken(tokens.idToken, document, state.nonce);
      const userInfo = await fetchUserInfo(tokens.accessToken, document.userinfoEndpoint);
      return {
        identity: buildIdentity(config, claims, userInfo),
        idToken: tokens.idToken,
        refreshToken: tokens.refreshToken,
        accessTokenExpiresAt:
          tokens.expiresIn > 0 ? now() + tokens.expiresIn * 1000 : 0,
        returnTo: state.returnTo,
      };
    },
    async refresh(input: {
      refreshToken: string;
      idToken?: string;
    }): Promise<OidcRefreshResult> {
      if (!input.refreshToken) {
        throw new OidcError('OIDC_REFRESH_TOKEN_MISSING', 'OIDC 缺少刷新令牌');
      }
      const document = await discoveryCache.get();
      const tokens = await exchangeRefreshToken(exchangeContext, {
        refreshToken: input.refreshToken,
        tokenEndpoint: document.tokenEndpoint,
      });
      const userInfo = await fetchUserInfo(tokens.accessToken, document.userinfoEndpoint);
      const identity = tokens.idToken
        ? buildIdentity(
            config,
            await verifyToken(tokens.idToken, document),
            userInfo,
          )
        : buildIdentityFromUserInfo(config, userInfo);
      return {
        identity,
        idToken: tokens.idToken || input.idToken || '',
        refreshToken: tokens.refreshToken || input.refreshToken,
        accessToken: tokens.accessToken,
        accessTokenExpiresAt:
          tokens.expiresIn > 0 ? now() + tokens.expiresIn * 1000 : 0,
      };
    },
    async revoke(refreshToken: string): Promise<boolean> {
      if (!refreshToken) {
        return false;
      }
      const document = await discoveryCache.get();
      if (!document.revocationEndpoint) {
        return false;
      }
      try {
        await revokeRefreshToken(exchangeContext, {
          refreshToken,
          revocationEndpoint: document.revocationEndpoint,
        });
        return true;
      } catch {
        return false;
      }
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
