import { createHash, randomBytes, randomUUID } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import {
  createOperatorPrincipal,
  type IdentityProvider,
  type Principal,
} from '../principal';
import { normalizeRoles, type Role } from '../roles';

/** 会话记录 */
export interface SessionRecord {
  /** 会话主键 */
  id: string;
  /** 令牌摘要 */
  tokenHash: string;
  /** 身份标识 */
  principalId: string;
  /** 身份类型 */
  kind: 'user';
  /** 登录名 */
  username: string;
  /** 展示名 */
  displayName: string;
  /** 租户 */
  tenantId: string;
  /** 角色 */
  roles: Role[];
  /** 身份提供方 */
  provider: IdentityProvider;
  /** IdP 主体标识 */
  subject: string;
  /** 创建时间 */
  createdAt: number;
  /** 最近访问时间 */
  lastSeenAt: number;
  /** 过期时间 */
  expiresAt: number;
  /** 客户端地址 */
  ip: string;
  /** 客户端 UA */
  userAgent: string;
  /** 外部身份令牌，用于登出提示 */
  idToken: string;
  /** 外部刷新令牌，用于刷新与登出撤销 */
  refreshToken: string;
  /** 访问令牌过期时间，未知时为 0 */
  accessTokenExpiresAt: number;
}

/** 会话文件结构 */
interface SessionFile {
  /** 文件版本 */
  version: 1;
  /** 会话列表 */
  sessions: SessionRecord[];
}

/** 创建会话入参 */
export interface CreateSessionInput {
  /** 身份标识 */
  principalId: string;
  /** 登录名 */
  username: string;
  /** 展示名 */
  displayName: string;
  /** 租户 */
  tenantId: string;
  /** 角色 */
  roles: Role[];
  /** 身份提供方 */
  provider: IdentityProvider;
  /** IdP 主体标识 */
  subject: string;
  /** 有效期（毫秒） */
  ttlMs: number;
  /** 客户端地址 */
  ip?: string;
  /** 客户端 UA */
  userAgent?: string;
  /** 外部身份令牌 */
  idToken?: string;
  /** 外部刷新令牌 */
  refreshToken?: string;
  /** 访问令牌过期时间 */
  accessTokenExpiresAt?: number;
}

/** 会话存储 */
export interface SessionStore {
  /** 加载持久化会话 */
  load(): void;
  /** 创建会话 */
  create(input: CreateSessionInput): { record: SessionRecord; token: string };
  /** 解析会话令牌 */
  resolve(token: string): Principal | null;
  /** 读取会话记录 */
  getByToken(token: string): SessionRecord | null;
  /** 撤销指定会话 */
  revoke(id: string): boolean;
  /** 按令牌撤销 */
  revokeByToken(token: string): boolean;
  /** 撤销指定身份的全部会话 */
  revokeByPrincipal(principalId: string): number;
  /** 列出指定身份的会话 */
  listByPrincipal(principalId: string): SessionRecord[];
  /** 列出全部会话 */
  listAll(): SessionRecord[];
  /** 清理过期会话 */
  cleanup(now?: number): number;
  /** 会话文件路径 */
  readonly filePath: string;
}

/** 会话存储选项 */
export interface CreateSessionStoreOptions {
  /** 会话文件路径 */
  filePath: string;
  /** 时间源 */
  now?: () => number;
  /** 会话上限 */
  maxSessions?: number;
}

/** 默认会话上限 */
const DEFAULT_MAX_SESSIONS = 5000;

/**
 * 计算令牌摘要
 * @param token 令牌
 * @returns 十六进制摘要
 */
const hashToken = (token: string): string =>
  createHash('sha256').update(token, 'utf8').digest('hex');

/**
 * 判断是否为普通对象
 * @param value 原始值
 * @returns 是否对象
 */
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * 归一化会话记录
 * @param value 原始值
 * @returns 会话记录或 null
 */
const normalizeRecord = (value: unknown): SessionRecord | null => {
  if (!isRecord(value)) {
    return null;
  }
  if (
    typeof value.id !== 'string' ||
    typeof value.tokenHash !== 'string' ||
    typeof value.principalId !== 'string' ||
    typeof value.username !== 'string' ||
    typeof value.tenantId !== 'string' ||
    typeof value.expiresAt !== 'number'
  ) {
    return null;
  }
  const provider: IdentityProvider =
    value.provider === 'operator'
      ? 'operator'
      : value.provider === 'ldap'
        ? 'ldap'
        : 'oidc';
  return {
    id: value.id,
    tokenHash: value.tokenHash,
    principalId: value.principalId,
    kind: 'user',
    username: value.username,
    displayName:
      typeof value.displayName === 'string' ? value.displayName : value.username,
    tenantId: value.tenantId,
    roles: normalizeRoles(value.roles),
    provider,
    subject: typeof value.subject === 'string' ? value.subject : '',
    createdAt:
      typeof value.createdAt === 'number' ? value.createdAt : Date.now(),
    lastSeenAt:
      typeof value.lastSeenAt === 'number' ? value.lastSeenAt : Date.now(),
    expiresAt: value.expiresAt,
    ip: typeof value.ip === 'string' ? value.ip : '',
    userAgent: typeof value.userAgent === 'string' ? value.userAgent : '',
    idToken: typeof value.idToken === 'string' ? value.idToken : '',
    refreshToken:
      typeof value.refreshToken === 'string' ? value.refreshToken : '',
    accessTokenExpiresAt:
      typeof value.accessTokenExpiresAt === 'number'
        ? value.accessTokenExpiresAt
        : 0,
  };
};

/**
 * 读取会话文件
 * @param filePath 文件路径
 * @returns 会话列表
 */
const readState = (filePath: string): SessionRecord[] => {
  if (!existsSync(filePath)) {
    return [];
  }
  try {
    const stat = lstatSync(filePath);
    if (!stat.isFile() || stat.isSymbolicLink()) {
      return [];
    }
    const parsed: unknown = JSON.parse(readFileSync(filePath, 'utf8'));
    if (!isRecord(parsed) || !Array.isArray(parsed.sessions)) {
      return [];
    }
    return parsed.sessions
      .map((item) => normalizeRecord(item))
      .filter((item): item is SessionRecord => item !== null);
  } catch {
    return [];
  }
};

/**
 * 原子写入会话文件
 * @param filePath 文件路径
 * @param sessions 会话列表
 */
const writeState = (filePath: string, sessions: SessionRecord[]): void => {
  if (existsSync(filePath) && lstatSync(filePath).isSymbolicLink()) {
    throw new Error('会话文件禁止使用符号链接');
  }
  mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
  const payload: SessionFile = { version: 1, sessions };
  const temporary = `${filePath}.${process.pid}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(payload, null, 2)}\n`, {
    mode: 0o600,
  });
  renameSync(temporary, filePath);
};

/**
 * 创建会话存储
 * @param options 选项
 * @returns 会话存储
 */
export const createSessionStore = (
  options: CreateSessionStoreOptions,
): SessionStore => {
  const now = options.now ?? Date.now;
  const maxSessions = Math.max(1, options.maxSessions ?? DEFAULT_MAX_SESSIONS);
  let sessions: SessionRecord[] = [];

  /** 持久化并裁剪 */
  const persist = (): void => {
    const sorted = [...sessions].sort((a, b) => b.createdAt - a.createdAt);
    sessions = sorted.slice(0, maxSessions);
    writeState(options.filePath, sessions);
  };

  /** 按令牌查找 */
  const findByToken = (token: string): SessionRecord | undefined => {
    if (!token) {
      return undefined;
    }
    const hash = hashToken(token);
    return sessions.find((item) => item.tokenHash === hash);
  };

  return {
    filePath: options.filePath,
    load(): void {
      const timestamp = now();
      sessions = readState(options.filePath).filter(
        (item) => item.expiresAt > timestamp,
      );
      persist();
    },
    create(input: CreateSessionInput): { record: SessionRecord; token: string } {
      const timestamp = now();
      const token = randomBytes(32).toString('base64url');
      const roles: Role[] =
        input.roles.length > 0 ? [...input.roles] : ['viewer'];
      const record: SessionRecord = {
        id: randomUUID(),
        tokenHash: hashToken(token),
        principalId: input.principalId,
        kind: 'user',
        username: input.username,
        displayName: input.displayName || input.username,
        tenantId: input.tenantId,
        roles,
        provider: input.provider,
        subject: input.subject,
        createdAt: timestamp,
        lastSeenAt: timestamp,
        expiresAt: timestamp + input.ttlMs,
        ip: input.ip ?? '',
        userAgent: input.userAgent ?? '',
        idToken: input.idToken ?? '',
        refreshToken: input.refreshToken ?? '',
        accessTokenExpiresAt: input.accessTokenExpiresAt ?? 0,
      };
      sessions = [...sessions, record];
      persist();
      return { record, token };
    },
    resolve(token: string): Principal | null {
      const record = findByToken(token);
      if (!record) {
        return null;
      }
      const timestamp = now();
      if (record.expiresAt <= timestamp) {
        sessions = sessions.filter((item) => item.id !== record.id);
        persist();
        return null;
      }
      if (timestamp - record.lastSeenAt >= 60 * 1000) {
        record.lastSeenAt = timestamp;
        persist();
      }
      if (record.provider === 'operator') {
        return createOperatorPrincipal('session', record.tenantId);
      }
      return {
        id: record.principalId,
        kind: 'user',
        username: record.username,
        displayName: record.displayName,
        tenantId: record.tenantId,
        roles: [...record.roles],
        source: 'session',
        provider: record.provider,
      };
    },
    getByToken(token: string): SessionRecord | null {
      const record = findByToken(token);
      return record ? { ...record, roles: [...record.roles] } : null;
    },
    revoke(id: string): boolean {
      const next = sessions.filter((item) => item.id !== id);
      if (next.length === sessions.length) {
        return false;
      }
      sessions = next;
      persist();
      return true;
    },
    revokeByToken(token: string): boolean {
      const record = findByToken(token);
      if (!record) {
        return false;
      }
      const next = sessions.filter((item) => item.id !== record.id);
      if (next.length === sessions.length) {
        return false;
      }
      sessions = next;
      persist();
      return true;
    },
    revokeByPrincipal(principalId: string): number {
      const before = sessions.length;
      sessions = sessions.filter((item) => item.principalId !== principalId);
      if (sessions.length === before) {
        return 0;
      }
      persist();
      return before - sessions.length;
    },
    listByPrincipal(principalId: string): SessionRecord[] {
      return sessions
        .filter((item) => item.principalId === principalId)
        .map((item) => ({ ...item, roles: [...item.roles] }));
    },
    listAll(): SessionRecord[] {
      return sessions.map((item) => ({ ...item, roles: [...item.roles] }));
    },
    cleanup(timestamp = now()): number {
      const before = sessions.length;
      sessions = sessions.filter((item) => item.expiresAt > timestamp);
      if (sessions.length !== before) {
        persist();
      }
      return before - sessions.length;
    },
  };
};
