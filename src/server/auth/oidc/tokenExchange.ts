import type { OidcClientAuthMethod, OidcConfig } from '../config';
import { createClientAssertion } from './clientAssertion';
import { OidcError } from './discovery';

/** OIDC HTTP 请求函数 */
export type OidcHttpRequest = (
  url: string,
  init: RequestInit,
) => Promise<Response>;

/** 令牌集合 */
export interface OidcTokenSet {
  /** 访问令牌 */
  accessToken: string;
  /** ID Token */
  idToken: string;
  /** 刷新令牌 */
  refreshToken: string;
  /** 访问令牌有效期（秒） */
  expiresIn: number;
}

/** 令牌交换上下文 */
export interface TokenExchangeContext {
  /** OIDC 配置 */
  config: OidcConfig;
  /** 时间源 */
  now: () => number;
  /** HTTP 请求函数 */
  request: OidcHttpRequest;
}

/** 授权码交换入参 */
export interface AuthorizationCodeInput {
  /** 授权码 */
  code: string;
  /** 回调地址 */
  redirectUri: string;
  /** PKCE 校验因子 */
  codeVerifier: string;
  /** 令牌端点 */
  tokenEndpoint: string;
}

/** 刷新令牌入参 */
export interface RefreshTokenInput {
  /** 刷新令牌 */
  refreshToken: string;
  /** 令牌端点 */
  tokenEndpoint: string;
}

/**
 * 解析客户端认证方式
 * @param config OIDC 配置
 * @returns 认证方式
 */
export const resolveClientAuthMethod = (
  config: OidcConfig,
): OidcClientAuthMethod => {
  if (config.clientAuthMethod) {
    return config.clientAuthMethod;
  }
  if (config.privateKeyPem) {
    return 'private_key_jwt';
  }
  if (config.clientCertPem && config.clientKeyPem) {
    return 'mtls';
  }
  return config.clientSecret ? 'client_secret_post' : 'none';
};

/**
 * 写入客户端认证参数
 * @param context 交换上下文
 * @param body 表单参数
 * @param headers 请求头
 * @param endpoint 目标端点
 */
const applyClientAuthentication = (
  context: TokenExchangeContext,
  body: URLSearchParams,
  headers: Record<string, string>,
  endpoint: string,
): void => {
  const config = context.config;
  const method = resolveClientAuthMethod(config);
  body.set('client_id', config.clientId);
  if (method === 'client_secret_post') {
    if (config.clientSecret) {
      body.set('client_secret', config.clientSecret);
    }
    return;
  }
  if (method === 'client_secret_basic') {
    const credential = `${encodeURIComponent(config.clientId)}:${encodeURIComponent(
      config.clientSecret,
    )}`;
    headers.authorization = `Basic ${Buffer.from(credential, 'utf8').toString(
      'base64',
    )}`;
    return;
  }
  if (method === 'private_key_jwt') {
    if (!config.privateKeyPem) {
      throw new OidcError(
        'OIDC_CLIENT_AUTH_INVALID',
        'OIDC private_key_jwt 私钥未配置',
      );
    }
    body.set(
      'client_assertion_type',
      'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
    );
    body.set(
      'client_assertion',
      createClientAssertion({
        clientId: config.clientId,
        privateKeyPem: config.privateKeyPem,
        algorithm: config.privateKeyAlg ?? 'RS256',
        keyId: config.privateKeyId ?? '',
        passphrase: config.privateKeyPassphrase ?? '',
        audience: config.privateKeyAudience || endpoint,
        now: context.now(),
      }),
    );
  }
};

/**
 * 解析令牌响应
 * @param raw 原始响应
 * @returns 令牌集合
 */
export const parseTokenResponse = (raw: unknown): OidcTokenSet => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new OidcError('OIDC_TOKEN_INVALID', 'OIDC 令牌响应格式非法');
  }
  const record = raw as Record<string, unknown>;
  const accessToken =
    typeof record.access_token === 'string' ? record.access_token : '';
  const idToken = typeof record.id_token === 'string' ? record.id_token : '';
  const refreshToken =
    typeof record.refresh_token === 'string' ? record.refresh_token : '';
  const expiresIn =
    typeof record.expires_in === 'number' && Number.isFinite(record.expires_in)
      ? Math.max(0, Math.floor(record.expires_in))
      : 0;
  if (!accessToken && !idToken) {
    throw new OidcError('OIDC_TOKEN_INVALID', 'OIDC 令牌响应缺少令牌');
  }
  return { accessToken, idToken, refreshToken, expiresIn };
};

/**
 * 撤销刷新令牌
 * @param context 交换上下文
 * @param input 撤销入参
 */
export const revokeRefreshToken = async (
  context: TokenExchangeContext,
  input: { refreshToken: string; revocationEndpoint: string },
): Promise<void> => {
  const body = new URLSearchParams({
    token: input.refreshToken,
    token_type_hint: 'refresh_token',
  });
  const headers: Record<string, string> = {};
  applyClientAuthentication(context, body, headers, input.revocationEndpoint);
  const response = await context.request(input.revocationEndpoint, {
    method: 'POST',
    headers: {
      ...headers,
      'content-type': 'application/x-www-form-urlencoded',
      accept: 'application/json',
    },
    body: body.toString(),
  });
  if (!response.ok) {
    throw new OidcError(
      'OIDC_REVOCATION_FAILED',
      `OIDC 令牌撤销失败：HTTP ${response.status}`,
    );
  }
};

/**
 * 提交令牌请求
 * @param context 交换上下文
 * @param endpoint 令牌端点
 * @param body 表单参数
 * @param headers 请求头
 * @returns 令牌集合
 */
const submitTokenRequest = async (
  context: TokenExchangeContext,
  endpoint: string,
  body: URLSearchParams,
  headers: Record<string, string>,
): Promise<OidcTokenSet> => {
  const response = await context.request(endpoint, {
    method: 'POST',
    headers: {
      ...headers,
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

/**
 * 交换授权码
 * @param context 交换上下文
 * @param input 入参
 * @returns 令牌集合
 */
export const exchangeAuthorizationCode = (
  context: TokenExchangeContext,
  input: AuthorizationCodeInput,
): Promise<OidcTokenSet> => {
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code: input.code,
    redirect_uri: input.redirectUri,
    code_verifier: input.codeVerifier,
  });
  const headers: Record<string, string> = {};
  applyClientAuthentication(context, body, headers, input.tokenEndpoint);
  return submitTokenRequest(context, input.tokenEndpoint, body, headers);
};

/**
 * 使用刷新令牌换取新令牌
 * @param context 交换上下文
 * @param input 入参
 * @returns 令牌集合
 */
export const exchangeRefreshToken = (
  context: TokenExchangeContext,
  input: RefreshTokenInput,
): Promise<OidcTokenSet> => {
  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: input.refreshToken,
  });
  const scopes = context.config.refreshScopes ?? [];
  if (scopes.length > 0) {
    body.set('scope', scopes.join(' '));
  }
  const headers: Record<string, string> = {};
  applyClientAuthentication(context, body, headers, input.tokenEndpoint);
  return submitTokenRequest(context, input.tokenEndpoint, body, headers);
};
