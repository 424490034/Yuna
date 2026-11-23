import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { sameNasAccount } from '../nas/identity';
import type { NasIdentity } from '../nas/types';
import {
  createDsmApi,
  isValidDsmUsername,
  isValidDsmVirtualPath,
  type DsmApi,
  type DsmContext,
} from './api';

/** DSM POSIX 账号记录 */
export interface DsmPosixAccount {
  /** 用户 UID */
  uid: number;
  /** 是否属于平台管理员组 */
  administrator: boolean;
}

/** DSM 账号校验选项 */
export interface SynologyAccountsOptions {
  /** DSM API */
  api: DsmApi;
  /** 平台管理员组名 */
  adminGroups?: string[];
  /** 账号数据库代次读取 */
  epoch?: (signal: AbortSignal) => Promise<string>;
  /** POSIX 账号读取 */
  posix?: (
    username: string,
    signal: AbortSignal,
  ) => Promise<DsmPosixAccount | null>;
}

/** 默认管理员组 */
const DEFAULT_ADMIN_GROUPS = ['administrators', 'admin'];

/** 会话缓存上限 */
const MAX_SESSIONS = 64;

/** DSM 会话校验结果 */
interface DsmValidatedSession {
  /** CSRF 令牌 */
  token: string;
  /** 平台身份 */
  identity: NasIdentity;
}

/** DSM 文件 ACL */
export interface DsmFileAcl {
  /** 是否可读 */
  read: boolean;
  /** 是否可写 */
  write: boolean;
  /** 是否可追加 */
  append: boolean;
  /** 是否可执行 */
  exec: boolean;
  /** 是否可删除 */
  del: boolean;
}

/** DSM 文件检查结果 */
export interface DsmFileInfo {
  /** 是否为目录 */
  isDirectory: boolean;
  /** ACL */
  acl: DsmFileAcl;
}

/**
 * 判断值是否为普通对象
 * @param value 原始值
 * @returns 是否对象
 */
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * 读取响应成功标记
 * @param value 原始值
 * @returns 数据对象或 null
 */
const readSuccessData = (value: unknown): Record<string, unknown> | null => {
  if (!isRecord(value) || value.success !== true || !isRecord(value.data)) {
    return null;
  }
  return value.data;
};

/**
 * 读取引导令牌
 * @param value 原始值
 * @returns 令牌或 null
 */
const readBootstrapToken = (value: unknown): string | null =>
  isRecord(value) && value.success === true && typeof value.SynoToken === 'string'
    ? value.SynoToken
    : null;

/**
 * 读取会话用户名
 * @param value 原始值
 * @returns 用户名或 null
 */
const readSessionUsername = (value: unknown): string | null => {
  const data = readSuccessData(value);
  return data && typeof data.username === 'string' ? data.username : null;
};

/**
 * 读取账号 UID
 * @param value 原始值
 * @returns UID 或 null
 */
const readAccountUid = (value: unknown, username: string): number | null => {
  const data = readSuccessData(value);
  if (!data || !Array.isArray(data.users) || data.users.length !== 1) {
    return null;
  }
  const first = data.users[0];
  if (!isRecord(first)) {
    return null;
  }
  if (
    first.name !== username ||
    typeof first.uid !== 'number' ||
    !Number.isInteger(first.uid) ||
    first.uid <= 0 ||
    first.uid > 0xfffffffe ||
    first.expired !== 'normal'
  ) {
    return null;
  }
  return first.uid;
};

/**
 * 读取 ACL 布尔字段
 * @param value 原始值
 * @returns 是否布尔
 */
const isAcl = (value: unknown): value is DsmFileAcl =>
  isRecord(value) &&
  typeof value.read === 'boolean' &&
  typeof value.write === 'boolean' &&
  typeof value.append === 'boolean' &&
  typeof value.exec === 'boolean' &&
  typeof value.del === 'boolean';

/**
 * 读取文件信息
 * @param value 原始值
 * @param virtualPath 虚拟路径
 * @param realPath 真实路径
 * @returns 文件信息或 null
 */
const readFileInfo = (
  value: unknown,
  virtualPath: string,
  realPath: string,
): DsmFileInfo | null => {
  const data = readSuccessData(value);
  if (!data || !Array.isArray(data.files) || data.files.length !== 1) {
    return null;
  }
  const first = data.files[0];
  if (!isRecord(first) || !isRecord(first.additional)) {
    return null;
  }
  const additional = first.additional;
  const perm = additional.perm;
  if (
    first.path !== virtualPath ||
    additional.real_path !== realPath ||
    typeof first.isdir !== 'boolean' ||
    !isRecord(perm) ||
    !isAcl(perm.acl)
  ) {
    return null;
  }
  return {
    isDirectory: first.isdir,
    acl: perm.acl,
  };
};

/**
 * 读取 POSIX 账号，私有账号数据库不可读时返回 null
 * @param username 用户名
 * @param adminGroups 管理员组
 * @param signal 取消信号
 * @returns POSIX 账号或 null
 */
const readPosixAccount = async (
  username: string,
  adminGroups: string[],
  signal: AbortSignal,
): Promise<DsmPosixAccount | null> => {
  const [passwd, group] = await Promise.all([
    readFile('/etc/passwd', { encoding: 'utf8', signal }),
    readFile('/etc/group', { encoding: 'utf8', signal }),
  ]);
  const passwdEntry = passwd
    .split('\n')
    .map((line) => line.split(':'))
    .find((fields) => fields[0] === username);
  if (!passwdEntry) {
    return null;
  }
  const uid = Number(passwdEntry[2]);
  const gid = passwdEntry[3];
  if (!Number.isInteger(uid) || uid <= 0) {
    return null;
  }
  const groups = group
    .split('\n')
    .map((line) => line.split(':'))
    .filter((fields) => fields.length >= 4 && adminGroups.includes(fields[0]));
  const administrator = groups.some(
    (fields) => fields[2] === gid || fields[3].split(',').includes(username),
  );
  return { uid, administrator };
};

/**
 * 读取账号数据库代次
 * @param signal 取消信号
 * @returns 代次字符串
 */
const readAccountEpoch = async (signal: AbortSignal): Promise<string> => {
  const values: string[] = [];
  for (const file of ['/etc/passwd', '/etc/group']) {
    signal.throwIfAborted();
    const info = await stat(file, { bigint: true });
    if (!info.isFile() || info.uid !== 0n || (info.mode & 0o022n) !== 0n) {
      throw new Error('DSM 账号数据库来源不受信');
    }
    values.push(
      [info.dev, info.ino, info.size, info.mtimeNs, info.ctimeNs].join(':'),
    );
  }
  return values.join('|');
};

/**
 * 创建 DSM 账号权威
 * @param options 选项
 * @returns 账号权威
 */
export const createSynologyAccounts = (options: SynologyAccountsOptions) => {
  const adminGroups = options.adminGroups ?? DEFAULT_ADMIN_GROUPS;
  const epoch = options.epoch ?? readAccountEpoch;
  const posix =
    options.posix ??
    ((username: string, signal: AbortSignal) =>
      readPosixAccount(username, adminGroups, signal));
  const sessions = new Map<string, { context: DsmContext }>();

  /**
   * 校验 DSM 会话与本地账号
   * @param context 会话上下文
   * @param signal 取消信号
   * @returns 校验结果或 null
   */
  const validate = async (
    context: DsmContext,
    signal: AbortSignal,
  ): Promise<DsmValidatedSession | null> => {
    const token = readBootstrapToken(
      await options.api(context, { kind: 'bootstrap' }, undefined, signal),
    );
    if (!token) {
      return null;
    }
    const username = readSessionUsername(
      await options.api(context, { kind: 'session' }, token, signal),
    );
    if (!username || !isValidDsmUsername(username)) {
      return null;
    }
    const before = await epoch(signal);
    const uid = readAccountUid(
      await options.api(context, { kind: 'account', username }, token, signal),
      username,
    );
    if (uid === null) {
      return null;
    }
    const account = await posix(username, signal);
    const after = await epoch(signal);
    if (!account || account.uid !== uid || !account.administrator || before !== after) {
      return null;
    }
    return {
      token,
      identity: {
        platform: 'synology',
        userId: String(uid),
        username,
        administrator: true,
        accountRevision: createHash('sha256')
          .update(`${after}|${uid}|${username}`)
          .digest('hex'),
      },
    };
  };

  /**
   * 缓存会话上下文
   * @param context 上下文
   * @param username 用户名
   * @returns 缓存条目
   */
  const remember = (
    context: DsmContext,
    username: string,
  ): { context: DsmContext } => {
    const existing = sessions.get(username);
    const entry =
      existing && JSON.stringify(existing.context) === JSON.stringify(context)
        ? existing
        : { context: { ...context } };
    sessions.delete(username);
    if (sessions.size >= MAX_SESSIONS) {
      const oldest = sessions.keys().next().value;
      if (oldest !== undefined) {
        sessions.delete(oldest);
      }
    }
    sessions.set(username, entry);
    return entry;
  };

  /**
   * 重新校验已缓存账号
   * @param username 用户名
   * @param signal 取消信号
   * @returns 校验结果或 null
   */
  const current = async (
    username: string,
    signal: AbortSignal,
  ): Promise<(DsmValidatedSession & { context: DsmContext }) | null> => {
    const entry = sessions.get(username);
    if (!entry) {
      return null;
    }
    try {
      const result = await validate(entry.context, signal);
      if (!result || result.identity.username !== username) {
        sessions.delete(username);
        return null;
      }
      if (sessions.get(username) !== entry) {
        return null;
      }
      sessions.delete(username);
      sessions.set(username, entry);
      return { ...result, context: entry.context };
    } catch (error) {
      sessions.delete(username);
      throw error;
    }
  };

  return {
    platform: 'synology' as const,

    /**
     * 校验并登记会话
     * @param context 上下文
     * @param signal 取消信号
     * @returns 身份或 null
     */
    async authenticate(
      context: DsmContext,
      signal: AbortSignal,
    ): Promise<NasIdentity | null> {
      const result = await validate(context, signal);
      if (!result) {
        return null;
      }
      remember(context, result.identity.username);
      return result.identity;
    },

    /**
     * 重新解析账号身份
     * @param identity 身份
     * @param signal 取消信号
     * @returns 当前身份或 null
     */
    async resolve(
      identity: NasIdentity,
      signal: AbortSignal,
    ): Promise<NasIdentity | null> {
      if (identity.platform !== 'synology') {
        return null;
      }
      const currentSession = await current(identity.username, signal);
      if (!currentSession || !sameNasAccount(currentSession.identity, identity)) {
        return null;
      }
      return currentSession.identity;
    },

    /**
     * 通过 DSM 文件接口检查真实路径与 ACL
     * @param identity 身份
     * @param candidate 真实路径
     * @param signal 取消信号
     * @returns 文件信息或 null
     */
    async inspectFile(
      identity: NasIdentity,
      candidate: string,
      signal: AbortSignal,
    ): Promise<DsmFileInfo | null> {
      const volumeMatch = /^\/volume[1-9]\d*(\/.*)?$/.exec(candidate);
      if (!volumeMatch) {
        return null;
      }
      const virtual = volumeMatch[1] || '/';
      if (!isValidDsmVirtualPath(virtual)) {
        return null;
      }
      const currentSession = await current(identity.username, signal);
      if (
        !currentSession ||
        !sameNasAccount(currentSession.identity, identity)
      ) {
        return null;
      }
      const value = await options.api(
        currentSession.context,
        { kind: 'file', path: virtual },
        currentSession.token,
        signal,
      );
      return readFileInfo(value, virtual, candidate);
    },
  };
};

/** DSM 账号权威类型 */
export type SynologyAccounts = ReturnType<typeof createSynologyAccounts>;

/**
 * 创建默认 DSM API
 * @param socketPath 套接字路径
 * @param timeoutMs 超时
 * @returns DSM API
 */
export const createDefaultDsmApi = (
  socketPath: string,
  timeoutMs: number,
): DsmApi => createDsmApi({ socketPath, timeoutMs });
