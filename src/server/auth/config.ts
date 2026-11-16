import path from 'node:path';
import type { Role } from './roles';

/** 会话 Cookie SameSite 取值 */
export type CookieSameSite = 'lax' | 'strict' | 'none';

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
/** 默认 OIDC 范围 */
const DEFAULT_OIDC_SCOPES = ['openid', 'profile', 'email'];
/** 默认 LDAP 过滤器模板 */
const DEFAULT_LDAP_USER_FILTER = '(uid={{username}})';
/** 默认请求超时 */
const DEFAULT_TIMEOUT_MS = 10000;

/**
 * 解析布尔环境变量
 * @param raw 原始值
 * @param fallback 默认值
 * @param name 变量名
 * @returns 布尔值
 */
const parseBool = (
  raw: string | undefined,
  fallback: boolean,
  name: string,
): boolean => {
  const value = (raw || '').trim().toLowerCase();
  if (!value) {
    return fallback;
  }
  if (['1', 'true', 'yes', 'on'].includes(value)) {
    return true;
  }
  if (['0', 'false', 'no', 'off'].includes(value)) {
    return false;
  }
  throw new Error(`${name} 非法：${raw}`);
};

/**
 * 解析正整数环境变量
 * @param raw 原始值
 * @param fallback 默认值
 * @param name 变量名
 * @returns 正整数
 */
const parsePositiveInt = (
  raw: string | undefined,
  fallback: number,
  name: string,
): number => {
  const value = (raw || '').trim();
  if (!value) {
    return fallback;
  }
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new Error(`${name} 非法：${raw}`);
  }
  return parsed;
};

/**
 * 解析逗号分隔列表
 * @param raw 原始值
 * @returns 列表
 */
const parseList = (raw: string | undefined): string[] =>
  (raw || '')
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);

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
 * 构建 OIDC 配置，缺少必要字段时返回 null
 * @param env 环境变量
 * @returns OIDC 配置
 */
const buildOidcConfig = (env: NodeJS.ProcessEnv): OidcConfig | null => {
  const issuer = (env.YUNA_OIDC_ISSUER || '').trim().replace(/\/+$/, '');
  const clientId = (env.YUNA_OIDC_CLIENT_ID || '').trim();
  const redirectUri = (env.YUNA_OIDC_REDIRECT_URI || '').trim();
  if (!issuer || !clientId || !redirectUri) {
    return null;
  }
  try {
    const parsed = new URL(issuer);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new Error('bad protocol');
    }
    new URL(redirectUri);
  } catch {
    throw new Error('YUNA_OIDC_ISSUER 或 YUNA_OIDC_REDIRECT_URI 非法');
  }
  return {
    enabled: true,
    issuer,
    clientId,
    clientSecret: (env.YUNA_OIDC_CLIENT_SECRET || '').trim(),
    redirectUri,
    scopes:
      parseList(env.YUNA_OIDC_SCOPES).length > 0
        ? parseList(env.YUNA_OIDC_SCOPES)
        : DEFAULT_OIDC_SCOPES,
    postLogoutRedirectUri: (env.YUNA_OIDC_POST_LOGOUT_REDIRECT_URI || '').trim(),
    roleClaim: (env.YUNA_OIDC_ROLE_CLAIM || 'groups').trim() || 'groups',
    usernameClaim:
      (env.YUNA_OIDC_USERNAME_CLAIM || 'preferred_username').trim() ||
      'preferred_username',
    displayNameClaim:
      (env.YUNA_OIDC_DISPLAY_NAME_CLAIM || 'name').trim() || 'name',
    emailClaim: (env.YUNA_OIDC_EMAIL_CLAIM || 'email').trim() || 'email',
    timeoutMs: parsePositiveInt(
      env.YUNA_OIDC_TIMEOUT_MS,
      DEFAULT_TIMEOUT_MS,
      'YUNA_OIDC_TIMEOUT_MS',
    ),
    clockSkewMs: parsePositiveInt(
      env.YUNA_OIDC_CLOCK_SKEW_MS,
      60000,
      'YUNA_OIDC_CLOCK_SKEW_MS',
    ),
  };
};

/**
 * 构建 LDAP 配置，缺少必要字段时返回 null
 * @param env 环境变量
 * @param cwd 工作目录
 * @returns LDAP 配置
 */
const buildLdapConfig = (
  env: NodeJS.ProcessEnv,
  cwd: string,
): LdapConfig | null => {
  const url = (env.YUNA_LDAP_URL || '').trim();
  const userBase = (env.YUNA_LDAP_USER_BASE || '').trim();
  if (!url || !userBase) {
    return null;
  }
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'ldap:' && parsed.protocol !== 'ldaps:') {
      throw new Error('bad protocol');
    }
  } catch {
    throw new Error(`YUNA_LDAP_URL 非法：${url}`);
  }
  const caFile = (env.YUNA_LDAP_CA_FILE || '').trim();
  return {
    enabled: true,
    url,
    startTls: parseBool(env.YUNA_LDAP_STARTTLS, false, 'YUNA_LDAP_STARTTLS'),
    tlsVerify: parseBool(env.YUNA_LDAP_TLS_VERIFY, true, 'YUNA_LDAP_TLS_VERIFY'),
    caFile: caFile ? path.resolve(cwd, caFile) : '',
    bindDn: (env.YUNA_LDAP_BIND_DN || '').trim(),
    bindPassword: env.YUNA_LDAP_BIND_PASSWORD || '',
    userBase,
    userFilter:
      (env.YUNA_LDAP_USER_FILTER || '').trim() || DEFAULT_LDAP_USER_FILTER,
    usernameAttribute:
      (env.YUNA_LDAP_USERNAME_ATTRIBUTE || 'uid').trim() || 'uid',
    displayNameAttribute:
      (env.YUNA_LDAP_DISPLAY_NAME_ATTRIBUTE || 'cn').trim() || 'cn',
    emailAttribute:
      (env.YUNA_LDAP_EMAIL_ATTRIBUTE || 'mail').trim() || 'mail',
    groupAttribute:
      (env.YUNA_LDAP_GROUP_ATTRIBUTE || 'memberOf').trim() || 'memberOf',
    timeoutMs: parsePositiveInt(
      env.YUNA_LDAP_TIMEOUT_MS,
      DEFAULT_TIMEOUT_MS,
      'YUNA_LDAP_TIMEOUT_MS',
    ),
  };
};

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
    oidc: buildOidcConfig(env),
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
