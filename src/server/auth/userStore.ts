import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import type { IdentityProvider } from './principal';
import { normalizeRoles, type Role } from './roles';

/** 用户记录 */
export interface UserRecord {
  /** 用户标识 */
  id: string;
  /** 租户 */
  tenantId: string;
  /** 登录名 */
  username: string;
  /** 展示名 */
  displayName: string;
  /** 邮箱 */
  email: string;
  /** 身份提供方 */
  provider: IdentityProvider;
  /** 外部主体标识 */
  subject: string;
  /** 角色 */
  roles: Role[];
  /** 角色是否由管理员固定 */
  rolesManaged: boolean;
  /** 是否禁用 */
  disabled: boolean;
  /** 创建时间 */
  createdAt: number;
  /** 更新时间 */
  updatedAt: number;
  /** 最近登录时间 */
  lastLoginAt: number;
}

/** 用户存储文件结构 */
interface UserFile {
  /** 文件版本 */
  version: 1;
  /** 用户列表 */
  users: UserRecord[];
}

/** 登录身份输入 */
export interface LoginIdentity {
  /** 租户 */
  tenantId: string;
  /** 登录名 */
  username: string;
  /** 展示名 */
  displayName: string;
  /** 邮箱 */
  email: string;
  /** 身份提供方 */
  provider: IdentityProvider;
  /** 外部主体标识 */
  subject: string;
  /** 分组映射得到的角色 */
  roles: Role[];
}

/** 用户存储 */
export interface UserStore {
  /** 加载持久化用户 */
  load(): void;
  /** 登录时写入或更新用户 */
  upsertFromIdentity(identity: LoginIdentity, now?: number): UserRecord;
  /** 读取用户 */
  get(id: string): UserRecord | null;
  /** 按提供方与登录名读取 */
  find(
    provider: IdentityProvider,
    username: string,
  ): UserRecord | null;
  /** 设置角色 */
  setRoles(id: string, roles: Role[], now?: number): UserRecord | null;
  /** 设置禁用状态 */
  setDisabled(id: string, disabled: boolean, now?: number): UserRecord | null;
  /** 列出用户 */
  list(): UserRecord[];
  /** 用户文件路径 */
  readonly filePath: string;
}

/** 用户存储选项 */
export interface CreateUserStoreOptions {
  /** 文件路径 */
  filePath: string;
}

/**
 * 判断是否为普通对象
 * @param value 原始值
 * @returns 是否对象
 */
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * 归一化用户记录
 * @param value 原始值
 * @returns 用户记录或 null
 */
const normalizeRecord = (value: unknown): UserRecord | null => {
  if (!isRecord(value)) {
    return null;
  }
  if (
    typeof value.id !== 'string' ||
    typeof value.username !== 'string' ||
    typeof value.tenantId !== 'string'
  ) {
    return null;
  }
  const provider: IdentityProvider = value.provider === 'ldap' ? 'ldap' : 'oidc';
  return {
    id: value.id,
    tenantId: value.tenantId,
    username: value.username,
    displayName:
      typeof value.displayName === 'string' ? value.displayName : value.username,
    email: typeof value.email === 'string' ? value.email : '',
    provider,
    subject: typeof value.subject === 'string' ? value.subject : value.username,
    roles: normalizeRoles(value.roles),
    rolesManaged: value.rolesManaged === true,
    disabled: value.disabled === true,
    createdAt: typeof value.createdAt === 'number' ? value.createdAt : Date.now(),
    updatedAt: typeof value.updatedAt === 'number' ? value.updatedAt : Date.now(),
    lastLoginAt:
      typeof value.lastLoginAt === 'number' ? value.lastLoginAt : 0,
  };
};

/**
 * 读取用户文件
 * @param filePath 文件路径
 * @returns 用户列表
 */
const readState = (filePath: string): UserRecord[] => {
  if (!existsSync(filePath)) {
    return [];
  }
  try {
    const stat = lstatSync(filePath);
    if (!stat.isFile() || stat.isSymbolicLink()) {
      return [];
    }
    const parsed: unknown = JSON.parse(readFileSync(filePath, 'utf8'));
    if (!isRecord(parsed) || !Array.isArray(parsed.users)) {
      return [];
    }
    return parsed.users
      .map((item) => normalizeRecord(item))
      .filter((item): item is UserRecord => item !== null);
  } catch {
    return [];
  }
};

/**
 * 原子写入用户文件
 * @param filePath 文件路径
 * @param users 用户列表
 */
const writeState = (filePath: string, users: UserRecord[]): void => {
  if (existsSync(filePath) && lstatSync(filePath).isSymbolicLink()) {
    throw new Error('用户文件禁止使用符号链接');
  }
  mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
  const payload: UserFile = { version: 1, users };
  const temporary = `${filePath}.${process.pid}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(payload, null, 2)}\n`, {
    mode: 0o600,
  });
  renameSync(temporary, filePath);
};

/**
 * 生成用户标识
 * @param identity 登录身份
 * @returns 用户标识
 */
export const buildUserId = (identity: LoginIdentity): string =>
  `${identity.provider}:${identity.tenantId}:${identity.subject}`;

/**
 * 创建用户存储
 * @param options 选项
 * @returns 用户存储
 */
export const createUserStore = (options: CreateUserStoreOptions): UserStore => {
  let users: UserRecord[] = [];

  /** 持久化 */
  const persist = (): void => {
    writeState(options.filePath, users);
  };

  return {
    filePath: options.filePath,
    load(): void {
      users = readState(options.filePath);
    },
    upsertFromIdentity(identity: LoginIdentity, now = Date.now()): UserRecord {
      const id = buildUserId(identity);
      const existing = users.find((item) => item.id === id);
      const roles: Role[] =
        identity.roles.length > 0 ? normalizeRoles(identity.roles) : ['viewer'];
      if (!existing) {
        const created: UserRecord = {
          id,
          tenantId: identity.tenantId,
          username: identity.username,
          displayName: identity.displayName || identity.username,
          email: identity.email,
          provider: identity.provider,
          subject: identity.subject,
          roles,
          rolesManaged: false,
          disabled: false,
          createdAt: now,
          updatedAt: now,
          lastLoginAt: now,
        };
        users = [...users, created];
        persist();
        return { ...created };
      }
      existing.username = identity.username;
      existing.displayName = identity.displayName || identity.username;
      existing.email = identity.email;
      existing.lastLoginAt = now;
      existing.updatedAt = now;
      if (!existing.rolesManaged) {
        existing.roles = roles;
      }
      persist();
      return { ...existing };
    },
    get(id: string): UserRecord | null {
      const record = users.find((item) => item.id === id);
      return record ? { ...record, roles: [...record.roles] } : null;
    },
    find(provider: IdentityProvider, username: string): UserRecord | null {
      const record = users.find(
        (item) => item.provider === provider && item.username === username,
      );
      return record ? { ...record, roles: [...record.roles] } : null;
    },
    setRoles(id: string, roles: Role[], now = Date.now()): UserRecord | null {
      const record = users.find((item) => item.id === id);
      if (!record) {
        return null;
      }
      record.roles = normalizeRoles(roles);
      record.rolesManaged = true;
      record.updatedAt = now;
      persist();
      return { ...record, roles: [...record.roles] };
    },
    setDisabled(
      id: string,
      disabled: boolean,
      now = Date.now(),
    ): UserRecord | null {
      const record = users.find((item) => item.id === id);
      if (!record) {
        return null;
      }
      record.disabled = disabled;
      record.updatedAt = now;
      persist();
      return { ...record, roles: [...record.roles] };
    },
    list(): UserRecord[] {
      return users
        .map((item) => ({ ...item, roles: [...item.roles] }))
        .sort((a, b) => a.createdAt - b.createdAt);
    },
  };
};

/**
 * 按分组解析角色
 * @param groups 分组列表
 * @param roleGroups 角色分组映射
 * @param fallback 默认角色
 * @returns 角色列表
 */
export const resolveRolesFromGroups = (
  groups: string[],
  roleGroups: Record<Role, string[]>,
  fallback: Role,
): Role[] => {
  const normalized = new Set(groups.map((item) => item.trim().toLowerCase()));
  const roles: Role[] = [];
  (['operator', 'admin', 'downloader', 'viewer'] as Role[]).forEach((role) => {
    const matched = roleGroups[role].some((group) =>
      normalized.has(group.trim().toLowerCase()),
    );
    if (matched) {
      roles.push(role);
    }
  });
  if (roles.includes('operator')) {
    return ['operator'];
  }
  return roles.length > 0 ? roles : [fallback];
};
