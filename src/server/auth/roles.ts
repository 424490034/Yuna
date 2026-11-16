/**
 * Headless 认证角色定义与权限矩阵
 */

/** 支持的角色 */
export type Role = 'operator' | 'admin' | 'downloader' | 'viewer';

/** 全部合法角色 */
export const ROLES: readonly Role[] = [
  'operator',
  'admin',
  'downloader',
  'viewer',
];

/** 默认角色 */
export const DEFAULT_ROLE: Role = 'viewer';

/**
 * 判断值是否为合法角色
 * @param value 原始值
 * @returns 是否合法角色
 */
export const isRole = (value: unknown): value is Role =>
  typeof value === 'string' && (ROLES as readonly string[]).includes(value);

/**
 * 归一化角色列表，过滤非法值并去重
 * @param input 原始值
 * @returns 合法角色列表
 */
export const normalizeRoles = (input: unknown): Role[] => {
  if (!Array.isArray(input)) {
    return [];
  }
  const result: Role[] = [];
  for (const item of input) {
    if (!isRole(item) || result.includes(item)) {
      continue;
    }
    result.push(item);
  }
  return result;
};

/**
 * 判断是否具备指定角色，operator 是超级角色
 * @param roles 当前角色
 * @param role 目标角色
 * @returns 是否具备
 */
export const hasRole = (roles: readonly Role[], role: Role): boolean =>
  roles.includes('operator') || roles.includes(role);

/**
 * 判断是否具备任一角色
 * @param roles 当前角色
 * @param required 目标角色集合
 * @returns 是否具备
 */
export const hasAnyRole = (
  roles: readonly Role[],
  required: readonly Role[],
): boolean => required.some((role) => hasRole(roles, role));

/**
 * 是否可写任务
 * @param roles 当前角色
 * @returns 是否可写
 */
export const canWriteTasks = (roles: readonly Role[]): boolean =>
  hasAnyRole(roles, ['operator', 'admin', 'downloader']);

/**
 * 是否可跨用户访问
 * @param roles 当前角色
 * @returns 是否可跨用户
 */
export const canManageAll = (roles: readonly Role[]): boolean =>
  hasAnyRole(roles, ['operator', 'admin']);

/**
 * 是否可管理用户与角色
 * @param roles 当前角色
 * @returns 是否可管理
 */
export const canManageUsers = (roles: readonly Role[]): boolean =>
  canManageAll(roles);

/**
 * 是否可查询审计
 * @param roles 当前角色
 * @returns 是否可查询
 */
export const canReadAudit = (roles: readonly Role[]): boolean =>
  canManageAll(roles);

/**
 * 是否可管理全局设置
 * @param roles 当前角色
 * @returns 是否可管理
 */
export const canManageSettings = (roles: readonly Role[]): boolean =>
  canManageAll(roles);

/**
 * 是否可撤销任意会话
 * @param roles 当前角色
 * @returns 是否可撤销
 */
export const canManageSessions = (roles: readonly Role[]): boolean =>
  canManageAll(roles);
