import type { AuthConfig } from './config';
import { createAuditLog, type AuditLog } from './audit';
import { createOwnershipRegistry, type OwnershipRegistry } from './ownership';
import {
  createOperatorPrincipal,
  createUserPrincipal,
  OPERATOR_PRINCIPAL_ID,
  OPERATOR_USERNAME,
  type IdentityProvider,
  type Principal,
} from './principal';
import { createUserStore, resolveRolesFromGroups, type UserStore } from './userStore';
import {
  createSessionStore,
  type SessionRecord,
  type SessionStore,
} from './session/sessionStore';
import {
  createOidcProvider,
  type OidcProvider,
} from './oidc/provider';
import {
  createLdapAuthenticator,
  type LdapAuthenticator,
} from './ldap/authenticator';
import { normalizeRoles, type Role } from './roles';
import type { LoginIdentity } from './userStore';

/** 外部身份 */
export interface ExternalIdentity {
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

/** 已签发会话 */
export interface IssuedSession {
  /** 身份 */
  principal: Principal;
  /** 会话令牌 */
  token: string;
  /** 会话记录 */
  record: SessionRecord;
}

/** 登录被拒绝错误 */
export class LoginDeniedError extends Error {
  /** 错误码 */
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'LoginDeniedError';
    this.code = code;
  }
}

/** Headless 认证运行时 */
export interface HeadlessAuthRuntime {
  /** 认证配置 */
  config: AuthConfig;
  /** 会话存储 */
  sessions: SessionStore;
  /** 用户存储 */
  users: UserStore;
  /** 审计日志 */
  audit: AuditLog;
  /** 任务归属注册表 */
  ownership: OwnershipRegistry;
  /** OIDC 提供方 */
  oidc: OidcProvider | null;
  /** LDAP 认证器 */
  ldap: LdapAuthenticator | null;
  /** 为外部身份签发会话 */
  issueSession(
    identity: ExternalIdentity,
    meta?: {
      ip?: string;
      userAgent?: string;
      idToken?: string;
      refreshToken?: string;
      accessTokenExpiresAt?: number;
    },
  ): IssuedSession;
  /** 为操作员令牌签发会话 */
  issueOperatorSession(meta?: {
    ip?: string;
    userAgent?: string;
  }): IssuedSession;
}

/** 创建运行时选项 */
export interface CreateHeadlessAuthRuntimeOptions {
  /** OIDC 提供方覆盖，用于测试 */
  oidc?: OidcProvider | null;
  /** LDAP 认证器覆盖，用于测试 */
  ldap?: LdapAuthenticator | null;
  /** fetch 实现 */
  fetchImpl?: typeof fetch;
  /** 时间源 */
  now?: () => number;
}

/**
 * 创建 Headless 认证运行时
 * @param config 认证配置
 * @param options 选项
 * @returns 认证运行时
 */
export const createHeadlessAuthRuntime = (
  config: AuthConfig,
  options: CreateHeadlessAuthRuntimeOptions = {},
): HeadlessAuthRuntime => {
  const now = options.now ?? Date.now;
  const sessions = createSessionStore({
    filePath: config.sessionFile,
    now,
  });
  sessions.load();
  const users = createUserStore({ filePath: config.userFile });
  users.load();
  const audit = createAuditLog({
    filePath: config.auditFile,
    now,
    maxEntries: config.auditMaxEntries,
  });
  const ownership = createOwnershipRegistry({ filePath: config.ownershipFile });
  ownership.load();
  const oidc =
    options.oidc !== undefined
      ? options.oidc
      : config.oidc
        ? createOidcProvider({
            config: config.oidc,
            fetchImpl: options.fetchImpl,
            now,
          })
        : null;
  const ldap =
    options.ldap !== undefined
      ? options.ldap
      : config.ldap
        ? createLdapAuthenticator({ config: config.ldap })
        : null;

  /** 签发会话 */
  const issueSession = (
    identity: ExternalIdentity,
    meta: {
      ip?: string;
      userAgent?: string;
      idToken?: string;
      refreshToken?: string;
      accessTokenExpiresAt?: number;
    } = {},
  ): IssuedSession => {
    const derivedRoles = resolveRolesFromGroups(
      identity.groups,
      config.roleGroups,
      config.defaultRole,
    );
    const loginIdentity: LoginIdentity = {
      tenantId: config.tenantId,
      username: identity.username,
      displayName: identity.displayName,
      email: identity.email,
      provider: identity.provider,
      subject: identity.subject,
      roles: derivedRoles,
    };
    const existing = users.get(
      `${identity.provider}:${config.tenantId}:${identity.subject}`,
    );
    if (existing?.disabled) {
      throw new LoginDeniedError('ACCOUNT_DISABLED', '账号已被禁用');
    }
    const user = users.upsertFromIdentity(loginIdentity, now());
    const roles: Role[] =
      user.roles.length > 0 ? normalizeRoles(user.roles) : derivedRoles;
    const principal = createUserPrincipal({
      id: user.id,
      username: user.username,
      displayName: user.displayName,
      tenantId: user.tenantId,
      roles,
      provider: identity.provider,
    });
    const created = sessions.create({
      principalId: principal.id,
      username: principal.username,
      displayName: principal.displayName,
      tenantId: principal.tenantId,
      roles,
      provider: identity.provider,
      subject: identity.subject,
      ttlMs: config.cookie.ttlMs,
      ip: meta.ip,
      userAgent: meta.userAgent,
      idToken: meta.idToken,
      refreshToken: meta.refreshToken,
      accessTokenExpiresAt: meta.accessTokenExpiresAt,
    });
    return { principal, token: created.token, record: created.record };
  };

  /** 签发操作员会话 */
  const issueOperatorSession = (
    meta: { ip?: string; userAgent?: string } = {},
  ): IssuedSession => {
    const principal = createOperatorPrincipal('session', config.tenantId);
    const created = sessions.create({
      principalId: OPERATOR_PRINCIPAL_ID,
      username: OPERATOR_USERNAME,
      displayName: principal.displayName,
      tenantId: config.tenantId,
      roles: principal.roles,
      provider: 'operator',
      subject: OPERATOR_PRINCIPAL_ID,
      ttlMs: config.cookie.ttlMs,
      ip: meta.ip,
      userAgent: meta.userAgent,
    });
    return { principal, token: created.token, record: created.record };
  };

  return {
    config,
    sessions,
    users,
    audit,
    ownership,
    oidc,
    ldap,
    issueSession,
    issueOperatorSession,
  };
};
