import type { OidcConfig } from '../config';
import type { LoginStateStore } from '../session/loginState';
import type { FetchJson, OidcDiscovery } from './discovery';
import type { OidcIdentity } from './identity';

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
  /** 刷新令牌 */
  refreshToken: string;
  /** 访问令牌过期时间 */
  accessTokenExpiresAt: number;
  /** 登录后返回路径 */
  returnTo: string;
}

/** 刷新结果 */
export interface OidcRefreshResult {
  /** 登录身份 */
  identity: OidcIdentity;
  /** ID Token */
  idToken: string;
  /** 刷新令牌 */
  refreshToken: string;
  /** 访问令牌 */
  accessToken: string;
  /** 访问令牌过期时间，未知时为 0 */
  accessTokenExpiresAt: number;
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
  /** 刷新登录状态 */
  refresh(input: {
    refreshToken: string;
    idToken?: string;
  }): Promise<OidcRefreshResult>;
  /** 撤销刷新令牌，返回是否实际调用撤销端点 */
  revoke(refreshToken: string): Promise<boolean>;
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
