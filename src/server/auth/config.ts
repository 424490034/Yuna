import path from 'node:path';
import type { Role } from './roles';
import {
  parseBool,
  parseList,
  parsePositiveInt,
} from './config/env';
import { buildLdapConfig } from './config/ldap';
import { buildOidcConfig } from './config/oidc';

/** 会话 Cookie SameSite 取值 */
export type CookieSameSite = 'lax' | 'strict' | 'none';

/** OIDC 客户端认证方式 */
export type OidcClientAuthMethod =
  | 'client_secret_post'
  | 'client_secret_basic'
  | 'private_key_jwt'
  | 'mtls'
  | 'none';

/** OIDC 客户端断言签名算法 */
export type OidcSigningAlgorithm = 'RS256' | 'ES256' | 'PS256';

/** 会话 Cookie 配置 */
export interface SessionCookieConfig {
  /** Cookie 名称 */
  name: string;
  /** 是否仅 HTTPS 传输 */
  secure: boolean;
  /** SameSite 策略 */
  sameSite: CookieSameSite;
  /** 会话有效期（毫秒） */
  ttlMs: number;
}

/** OIDC 配置 */
export interface OidcConfig {
  /** 是否启用 */
  enabled: boolean;
  /** 签发方 */
  issuer: string;
  /** 客户端 ID */
  clientId: string;
  /** 客户端密钥 */
  clientSecret: string;
  /** 回调地址 */
  redirectUri: string;
  /** 请求范围 */
  scopes: string[];
  /** 登出后跳转地址 */
  postLogoutRedirectUri: string;
  /** 角色声明字段 */
  roleClaim: string;
  /** 用户名声明字段 */
  usernameClaim: string;
  /** 展示名声明字段 */
  displayNameClaim: string;
  /** 邮箱声明字段 */
  emailClaim: string;
  /** 请求超时（毫秒） */
  timeoutMs: number;
  /** 允许的时钟偏移（毫秒） */
  clockSkewMs: number;
  /** 客户端认证方式 */
  clientAuthMethod?: OidcClientAuthMethod;
  /** private_key_jwt 私钥内容 */
  privateKeyPem?: string;
  /** private_key_jwt 密钥标识 */
  privateKeyId?: string;
  /** private_key_jwt 签名算法 */
  privateKeyAlg?: OidcSigningAlgorithm;
  /** private_key_jwt 断言受众，缺省使用令牌端点 */
  privateKeyAudience?: string;
  /** private_key_jwt 私钥口令 */
  privateKeyPassphrase?: string;
  /** 刷新时请求范围 */
  refreshScopes?: string[];
  /** 自定义 CA 证书链 */
  caPem?: string;
  /** 是否校验服务端证书 */
  tlsVerify?: boolean;
  /** mTLS 客户端证书 */
  clientCertPem?: string;
  /** mTLS 客户端私钥 */
  clientKeyPem?: string;
  /** mTLS 客户端私钥口令 */
  clientKeyPassphrase?: string;
}

/** LDAP 配置 */
export interface LdapConfig {
  /** 是否启用 */
  enabled: boolean;
  /** 服务地址，支持 ldap:// 与 ldaps:// */
  url: string;
  /** 是否使用 StartTLS */
  startTls: boolean;
  /** 是否校验服务端证书 */
  tlsVerify: boolean;
  /** CA 文件 */
  caFile: string;
  /** 自定义 CA 证书链 */
  caPem?: string;
  /** mTLS 客户端证书 */
  certPem?: string;
  /** mTLS 客户端私钥 */
  keyPem?: string;
  /** mTLS 客户端私钥口令 */
  keyPassphrase?: string;
  /** 服务账号 DN */
  bindDn: string;
  /** 服务账号密码 */
  bindPassword: string;
  /** 用户搜索根 DN */
  userBase: string;
  /** 用户搜索过滤器模板，使用 {{username}} 占位 */
  userFilter: string;
  /** 用户名属性 */
  usernameAttribute: string;
  /** 展示名属性 */
  displayNameAttribute: string;
  /** 邮箱属性 */
  emailAttribute: string;
  /** 用户组属性 */
  groupAttribute: string;
  /** 请求超时（毫秒） */
  timeoutMs: number;
}

/** 认证完整配置 */
export interface AuthConfig {
  /** 租户标识 */
  tenantId: string;
  /** 默认角色 */
  defaultRole: Role;
  /** 角色分组映射 */
  roleGroups: Record<Role, string[]>;
  /** 会话 Cookie */
  cookie: SessionCookieConfig;
  /** OIDC 配置，未完整配置时为 null */
  oidc: OidcConfig | null;
  /** LDAP 配置，未完整配置时为 null */
  ldap: LdapConfig | null;
  /** 会话持久化文件 */
  sessionFile: string;
  /** 用户持久化文件 */
  userFile: string;
  /** 审计文件 */
  auditFile: string;
  /** 任务归属文件 */
  ownershipFile: string;
  /** 审计最大保留条数 */
  auditMaxEntries: number;
}

/** 默认租户 */
const DEFAULT_TENANT_ID = 'default';
/** 默认会话有效期 12 小时 */
const DEFAULT_SESSION_TTL_MS = 12 * 60 * 60 * 1000;
/** 默认审计保留条数 */
const DEFAULT_AUDIT_MAX_ENTRIES = 10000;

/**
 * 解析 SameSite
 * @param raw 原始值
 * @returns SameSite
 */
const parseSameSite = (raw: string | undefined): CookieSameSite => {
  const value = (raw || 'lax').trim().toLowerCase();
  if (value === 'lax' || value === 'strict' || value === 'none') {
    return value;
  }
  throw new Error(`YUNA_SESSION_COOKIE_SAMESITE 非法：${raw}`);
};

/**
 * 解析角色分组映射
 * @param env 环境变量
 * @returns 角色分组映射
 */
const parseRoleGroups = (
  env: NodeJS.ProcessEnv,
): Record<Role, string[]> => ({
  operator: parseList(env.YUNA_AUTH_OPERATOR_GROUPS),
  admin: parseList(env.YUNA_AUTH_ADMIN_GROUPS),
  downloader: parseList(env.YUNA_AUTH_DOWNLOADER_GROUPS),
  viewer: parseList(env.YUNA_AUTH_VIEWER_GROUPS),
});

/**
 * 解析认证配置
 * @param env 环境变量
 * @param cwd 工作目录
 * @param dataDir 数据目录
 * @param tlsEnabled 是否启用 HTTPS
 * @returns 认证配置
 */
export const loadAuthConfig = (
  env: NodeJS.ProcessEnv,
  cwd: string,
  dataDir: string,
  tlsEnabled: boolean,
): AuthConfig => {
  const cookieSecure = parseBool(
    env.YUNA_SESSION_COOKIE_SECURE,
    tlsEnabled,
    'YUNA_SESSION_COOKIE_SECURE',
  );
  const sameSite = parseSameSite(env.YUNA_SESSION_COOKIE_SAMESITE);
  if (sameSite === 'none' && !cookieSecure) {
    throw new Error('SameSite=None 必须启用 YUNA_SESSION_COOKIE_SECURE');
  }
  return {
    tenantId: (env.YUNA_AUTH_TENANT_ID || '').trim() || DEFAULT_TENANT_ID,
    defaultRole: 'viewer',
    roleGroups: parseRoleGroups(env),
    cookie: {
      name: (env.YUNA_SESSION_COOKIE_NAME || '').trim() || 'yuna_session',
      secure: cookieSecure,
      sameSite,
      ttlMs: parsePositiveInt(
        env.YUNA_SESSION_TTL_MS,
        DEFAULT_SESSION_TTL_MS,
        'YUNA_SESSION_TTL_MS',
      ),
    },
    oidc: buildOidcConfig(env, cwd),
    ldap: buildLdapConfig(env, cwd),
    sessionFile: path.join(dataDir, 'auth-sessions.json'),
    userFile: path.join(dataDir, 'auth-users.json'),
    auditFile: path.join(dataDir, 'audit.jsonl'),
    ownershipFile: path.join(dataDir, 'task-ownership.json'),
    auditMaxEntries: parsePositiveInt(
      env.YUNA_AUDIT_MAX_ENTRIES,
      DEFAULT_AUDIT_MAX_ENTRIES,
      'YUNA_AUDIT_MAX_ENTRIES',
    ),
  };
};

/**
 * 生成认证公开摘要
 * @param config 认证配置
 * @returns 公开摘要
 */
export const toPublicAuthConfig = (
  config: AuthConfig,
): Record<string, unknown> => ({
  tenantId: config.tenantId,
  oidcEnabled: Boolean(config.oidc),
  ldapEnabled: Boolean(config.ldap),
  sessionCookie: {
    name: config.cookie.name,
    secure: config.cookie.secure,
    sameSite: config.cookie.sameSite,
    ttlMs: config.cookie.ttlMs,
  },
  roleGroups: {
    operator: [...config.roleGroups.operator],
    admin: [...config.roleGroups.admin],
    downloader: [...config.roleGroups.downloader],
    viewer: [...config.roleGroups.viewer],
  },
});
