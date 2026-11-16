import { AsyncLocalStorage } from 'node:async_hooks';
import type { Principal } from '../../auth/principal';
import { createUserPrincipal } from '../../auth/principal';
import type { Role } from '../../auth/roles';
import type { NasIdentity, NasPlatform } from './types';

/** 合法平台列表 */
const PLATFORMS: readonly NasPlatform[] = ['synology', 'fnos'];

/** 账号标识最大长度 */
const MAX_IDENTIFIER_LENGTH = 256;

/** 身份上下文存储 */
const storage = new AsyncLocalStorage<{ identity: NasIdentity }>();

/**
 * 判断字符串是否包含控制字符
 * @param value 原始字符串
 * @returns 是否包含控制字符
 */
const hasControlCharacter = (value: string): boolean => {
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
};

/**
 * 判断值是否为合法的 NAS 标识
 * @param value 原始值
 * @returns 是否合法
 */
export const isNasIdentifier = (value: unknown): value is string =>
  typeof value === 'string' &&
  value.length > 0 &&
  value.length <= MAX_IDENTIFIER_LENGTH &&
  !hasControlCharacter(value);

/**
 * 判断值是否为合法平台
 * @param value 原始值
 * @returns 是否为合法平台
 */
export const isNasPlatform = (value: unknown): value is NasPlatform =>
  typeof value === 'string' &&
  (PLATFORMS as readonly string[]).includes(value);

/**
 * 归一化平台返回的身份对象
 * @param value 原始值
 * @returns 合法身份或 null
 */
export const normalizeNasIdentity = (value: unknown): NasIdentity | null => {
  if (!value || typeof value !== 'object') {
    return null;
  }
  const record = value as Record<string, unknown>;
  if (
    !isNasPlatform(record.platform) ||
    !isNasIdentifier(record.userId) ||
    !isNasIdentifier(record.username) ||
    typeof record.administrator !== 'boolean'
  ) {
    return null;
  }
  const identity: NasIdentity = {
    platform: record.platform,
    userId: record.userId,
    username: record.username,
    administrator: record.administrator,
  };
  if (record.accountRevision !== undefined) {
    if (!isNasIdentifier(record.accountRevision)) {
      return null;
    }
    identity.accountRevision = record.accountRevision;
  }
  return identity;
};

/**
 * 判断两个身份是否为同一账号
 * @param left 身份
 * @param right 身份
 * @returns 是否同一账号
 */
export const sameNasAccount = (
  left: NasIdentity,
  right: NasIdentity,
): boolean =>
  left.platform === right.platform &&
  left.userId === right.userId &&
  left.username === right.username &&
  left.accountRevision === right.accountRevision;

/**
 * 把 NAS 身份映射为请求主体
 * @param identity NAS 身份
 * @param options 映射选项
 * @returns 请求主体
 */
export const toNasPrincipal = (
  identity: NasIdentity,
  options: {
    tenantId: string;
    adminRole: Role;
    userRole: Role;
  },
): Principal =>
  createUserPrincipal({
    id: `nas:${identity.platform}:${identity.userId}`,
    username: identity.username,
    displayName: identity.username,
    tenantId: options.tenantId,
    roles: [identity.administrator ? options.adminRole : options.userRole],
    provider: identity.platform,
    source: 'nas',
  });

/**
 * 以受信网关身份执行请求处理
 * @param identity 身份
 * @param operation 操作
 * @returns 操作结果
 */
export const runAsNasGatewayUser = <T>(
  identity: NasIdentity,
  operation: () => T,
): T => storage.run({ identity }, operation);