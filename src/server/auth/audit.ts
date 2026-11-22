import { randomUUID } from 'node:crypto';
import {
  appendFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import type { PrincipalKind } from './principal';

/** 审计动作 */
export type AuditAction =
  | 'login.success'
  | 'login.failure'
  | 'logout'
  | 'permission.denied'
  | 'session.revoke'
  | 'session.refresh'
  | 'user.role.update'
  | 'user.disable'
  | 'user.enable'
  | 'audit.query';

/** 全部审计动作 */
export const AUDIT_ACTIONS: readonly AuditAction[] = [
  'login.success',
  'login.failure',
  'logout',
  'permission.denied',
  'session.revoke',
  'session.refresh',
  'user.role.update',
  'user.disable',
  'user.enable',
  'audit.query',
];

/** 审计结果 */
export type AuditOutcome = 'success' | 'failure';

/** 审计条目 */
export interface AuditEntry {
  /** 主键 */
  id: string;
  /** 发生时间 */
  at: number;
  /** 动作 */
  action: AuditAction;
  /** 结果 */
  outcome: AuditOutcome;
  /** 身份标识 */
  principalId: string;
  /** 身份类型 */
  principalKind: PrincipalKind | 'anonymous';
  /** 登录名 */
  username: string;
  /** 租户 */
  tenantId: string;
  /** 客户端地址 */
  ip: string;
  /** 客户端 UA */
  userAgent: string;
  /** 目标对象 */
  target: string;
  /** 附加信息（已脱敏） */
  detail: Record<string, unknown>;
}

/** 写入审计入参 */
export interface AuditInput {
  /** 动作 */
  action: AuditAction;
  /** 结果 */
  outcome: AuditOutcome;
  /** 身份摘要 */
  principal?: {
    id: string;
    kind: PrincipalKind;
    username: string;
    tenantId: string;
  } | null;
  /** 客户端地址 */
  ip?: string;
  /** 客户端 UA */
  userAgent?: string;
  /** 目标对象 */
  target?: string;
  /** 附加信息 */
  detail?: Record<string, unknown>;
}

/** 审计查询入参 */
export interface AuditQuery {
  /** 偏移量 */
  offset: number;
  /** 数量上限 */
  limit: number;
  /** 动作过滤 */
  action: AuditAction | null;
  /** 结果过滤 */
  outcome: AuditOutcome | null;
  /** 身份过滤 */
  principalId: string | null;
  /** 起始时间（含） */
  from: number | null;
  /** 结束时间（不含） */
  to: number | null;
}

/** 审计查询结果 */
export interface AuditQueryResult {
  /** 条目 */
  entries: AuditEntry[];
  /** 过滤后总数 */
  total: number;
  /** 偏移量 */
  offset: number;
  /** 数量上限 */
  limit: number;
}

/** 审计日志 */
export interface AuditLog {
  /** 追加审计 */
  append(input: AuditInput): Promise<AuditEntry>;
  /** 分页查询 */
  query(input: AuditQuery): Promise<AuditQueryResult>;
  /** 文件路径 */
  readonly filePath: string;
}

/** 审计存储选项 */
export interface CreateAuditLogOptions {
  /** 文件路径 */
  filePath: string;
  /** 时间源 */
  now?: () => number;
  /** 最大保留条数 */
  maxEntries?: number;
}

/** 默认最大保留条数 */
const DEFAULT_MAX_ENTRIES = 10000;

/** 敏感字段片段 */
const SENSITIVE_KEY_PARTS = [
  'password',
  'passwd',
  'secret',
  'token',
  'credential',
  'authorization',
  'cookie',
  'apikey',
  'api_key',
  'privatekey',
  'private_key',
];

/** 脱敏占位 */
const REDACTED = '[REDACTED]';

/** 最大递归深度 */
const MAX_REDACT_DEPTH = 4;

/**
 * 判断字段名是否敏感
 * @param key 字段名
 * @returns 是否敏感
 */
const isSensitiveKey = (key: string): boolean => {
  const normalized = key.toLowerCase().replace(/[-.]/g, '_');
  return SENSITIVE_KEY_PARTS.some((part) => normalized.includes(part));
};

/**
 * 递归脱敏
 * @param value 原始值
 * @param depth 当前深度
 * @returns 脱敏后的值
 */
export const redactSensitive = (value: unknown, depth = 0): unknown => {
  if (depth > MAX_REDACT_DEPTH) {
    return '[TRUNCATED]';
  }
  if (value === null || typeof value !== 'object') {
    if (typeof value === 'string' && value.length > 512) {
      return `${value.slice(0, 512)}...`;
    }
    return value;
  }
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => redactSensitive(item, depth + 1));
  }
  const result: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    result[key] = isSensitiveKey(key)
      ? REDACTED
      : redactSensitive(item, depth + 1);
  }
  return result;
};

/**
 * 解析审计行
 * @param raw 原始行
 * @returns 审计条目或 null
 */
const parseLine = (raw: string): AuditEntry | null => {
  if (!raw.trim()) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') {
      return null;
    }
    const record = parsed as Record<string, unknown>;
    if (
      typeof record.id !== 'string' ||
      typeof record.at !== 'number' ||
      typeof record.action !== 'string' ||
      typeof record.outcome !== 'string'
    ) {
      return null;
    }
    return record as unknown as AuditEntry;
  } catch {
    return null;
  }
};

/**
 * 读取审计文件
 * @param filePath 文件路径
 * @returns 审计条目
 */
const readEntries = (filePath: string): AuditEntry[] => {
  if (!existsSync(filePath)) {
    return [];
  }
  try {
    const stat = lstatSync(filePath);
    if (!stat.isFile() || stat.isSymbolicLink()) {
      return [];
    }
    return readFileSync(filePath, 'utf8')
      .split('\n')
      .map((line) => parseLine(line))
      .filter((item): item is AuditEntry => item !== null);
  } catch {
    return [];
  }
};

/**
 * 判断条目是否匹配查询
 * @param entry 审计条目
 * @param query 查询条件
 * @returns 是否匹配
 */
const matches = (entry: AuditEntry, query: AuditQuery): boolean => {
  if (query.action && entry.action !== query.action) {
    return false;
  }
  if (query.outcome && entry.outcome !== query.outcome) {
    return false;
  }
  if (query.principalId && entry.principalId !== query.principalId) {
    return false;
  }
  if (query.from !== null && entry.at < query.from) {
    return false;
  }
  if (query.to !== null && entry.at >= query.to) {
    return false;
  }
  return true;
};

/**
 * 创建审计日志
 * @param options 选项
 * @returns 审计日志
 */
export const createAuditLog = (options: CreateAuditLogOptions): AuditLog => {
  const now = options.now ?? Date.now;
  const maxEntries = Math.max(1, options.maxEntries ?? DEFAULT_MAX_ENTRIES);
  let queue: Promise<void> = Promise.resolve();
  let pendingPrune = 0;

  /** 写入并裁剪文件 */
  const writeEntry = (entry: AuditEntry): void => {
    if (
      existsSync(options.filePath) &&
      lstatSync(options.filePath).isSymbolicLink()
    ) {
      throw new Error('审计文件禁止使用符号链接');
    }
    mkdirSync(path.dirname(options.filePath), { recursive: true, mode: 0o700 });
    appendFileSync(options.filePath, `${JSON.stringify(entry)}\n`, {
      mode: 0o600,
    });
    pendingPrune += 1;
    if (pendingPrune < 100) {
      return;
    }
    pendingPrune = 0;
    const entries = readEntries(options.filePath);
    if (entries.length <= maxEntries) {
      return;
    }
    const kept = entries.slice(entries.length - maxEntries);
    const temporary = `${options.filePath}.${process.pid}.tmp`;
    writeFileSync(
      temporary,
      kept.map((item) => JSON.stringify(item)).join('\n') + '\n',
      { mode: 0o600 },
    );
    renameSync(temporary, options.filePath);
  };

  return {
    filePath: options.filePath,
    append(input: AuditInput): Promise<AuditEntry> {
      const entry: AuditEntry = {
        id: randomUUID(),
        at: now(),
        action: input.action,
        outcome: input.outcome,
        principalId: input.principal?.id ?? 'anonymous',
        principalKind: input.principal?.kind ?? 'anonymous',
        username: input.principal?.username ?? '',
        tenantId: input.principal?.tenantId ?? '',
        ip: input.ip ?? '',
        userAgent: (input.userAgent ?? '').slice(0, 256),
        target: (input.target ?? '').slice(0, 256),
        detail: (redactSensitive(input.detail ?? {}) as Record<string, unknown>),
      };
      const run = queue.then(
        () => writeEntry(entry),
        () => writeEntry(entry),
      );
      queue = run.then(
        () => undefined,
        () => undefined,
      );
      return run.then(() => entry);
    },
    async query(input: AuditQuery): Promise<AuditQueryResult> {
      await queue;
      const entries = readEntries(options.filePath)
        .filter((entry) => matches(entry, input))
        .sort((a, b) => b.at - a.at);
      return {
        entries: entries.slice(input.offset, input.offset + input.limit),
        total: entries.length,
        offset: input.offset,
        limit: input.limit,
      };
    },
  };
};
