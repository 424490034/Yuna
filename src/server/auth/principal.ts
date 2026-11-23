import { canManageAll, hasAnyRole, type Role } from './roles';

/** 身份类型 */
export type PrincipalKind = 'operator' | 'user' | 'device';

/** 身份来源 */
export type PrincipalSource =
  | 'operator-token'
  | 'device-token'
  | 'loopback'
  | 'session'
  | 'nas';

/** 外部身份提供方 */
export type IdentityProvider =
  | 'oidc'
  | 'ldap'
  | 'operator'
  | 'synology'
  | 'fnos';

/** 请求身份 */
export interface Principal {
  /** 稳定身份标识 */
  id: string;
  /** 身份类型 */
  kind: PrincipalKind;
  /** 登录名 */
  username: string;
  /** 展示名 */
  displayName: string;
  /** 租户标识 */
  tenantId: string;
  /** 角色列表 */
  roles: Role[];
  /** 身份来源 */
  source: PrincipalSource;
  /** 外部身份提供方 */
  provider?: IdentityProvider;
}

/** 内置操作员身份标识 */
export const OPERATOR_PRINCIPAL_ID = 'operator';

/** 内置操作员用户名 */
export const OPERATOR_USERNAME = 'operator';

/**
 * 创建内置操作员身份
 * @param source 身份来源
 * @param tenantId 租户
 * @returns 操作员身份
 */
export const createOperatorPrincipal = (
  source: PrincipalSource,
  tenantId = 'default',
): Principal => ({
  id: OPERATOR_PRINCIPAL_ID,
  kind: 'operator',
  username: OPERATOR_USERNAME,
  displayName: 'Operator',
  tenantId,
  roles: ['operator'],
  source,
});

/**
 * 创建设备身份，仅授予下载写入能力
 * @param input 设备信息
 * @returns 设备身份
 */
export const createDevicePrincipal = (input: {
  id: string;
  name: string;
  tenantId: string;
}): Principal => ({
  id: input.id,
  kind: 'device',
  username: input.name || 'device',
  displayName: input.name || 'Device',
  tenantId: input.tenantId,
  roles: ['downloader'],
  source: 'device-token',
});

/**
 * 创建用户身份
 * @param input 用户信息
 * @returns 用户身份
 */
export const createUserPrincipal = (input: {
  id: string;
  username: string;
  displayName: string;
  tenantId: string;
  roles: Role[];
  provider: IdentityProvider;
  source?: PrincipalSource;
}): Principal => ({
  id: input.id,
  kind: 'user',
  username: input.username,
  displayName: input.displayName || input.username,
  tenantId: input.tenantId,
  roles: input.roles.length > 0 ? input.roles : ['viewer'],
  source: input.source ?? 'session',
  provider: input.provider,
});

/**
 * 判断身份是否可跨用户访问
 * @param principal 身份
 * @returns 是否可跨用户
 */
export const isUnrestrictedPrincipal = (principal: Principal): boolean =>
  canManageAll(principal.roles);

/**
 * 判断身份是否具备指定角色
 * @param principal 身份
 * @param role 角色
 * @returns 是否具备
 */
export const principalHasRole = (principal: Principal, role: Role): boolean =>
  hasAnyRole(principal.roles, [role]);

/**
 * 生成可对外输出的身份摘要
 * @param principal 身份
 * @returns 摘要
 */
export const toPrincipalSummary = (
  principal: Principal,
): Record<string, unknown> => ({
  id: principal.id,
  kind: principal.kind,
  username: principal.username,
  displayName: principal.displayName,
  tenantId: principal.tenantId,
  roles: [...principal.roles],
  source: principal.source,
  provider: principal.provider ?? null,
});
