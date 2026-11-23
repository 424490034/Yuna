import { readClaimString, readClaimStringArray } from '../claims';
import type { OidcConfig } from '../config';
import type { IdentityProvider } from '../principal';
import { OidcError } from './discovery';
import type { IdTokenClaims } from './idToken';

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

/**
 * 构建登录身份
 * @param config OIDC 配置
 * @param claims ID Token 声明
 * @param userInfo 用户信息
 * @returns 登录身份
 */
export const buildIdentity = (
  config: OidcConfig,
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

/**
 * 基于用户信息构建身份，刷新流程无 ID Token 时使用
 * @param config OIDC 配置
 * @param userInfo 用户信息
 * @returns 登录身份
 */
export const buildIdentityFromUserInfo = (
  config: OidcConfig,
  userInfo: Record<string, unknown>,
): OidcIdentity => {
  const subject = typeof userInfo.sub === 'string' ? userInfo.sub : '';
  if (!subject) {
    throw new OidcError('OIDC_REFRESH_INVALID', 'OIDC 刷新响应缺少主体');
  }
  const claims: IdTokenClaims = {
    ...userInfo,
    iss: config.issuer,
    sub: subject,
    aud: config.clientId,
    exp: 0,
    iat: 0,
  };
  return buildIdentity(config, claims, userInfo);
};
