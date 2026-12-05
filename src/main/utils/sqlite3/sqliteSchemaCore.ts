/**
 * sqliteSchemaCore — SQLite 幂等 schema 初始化与有界 BUSY 重试（纯语义核心）
 *
 * 口径：
 * - 先以 query_only 只读事务跑幂等 apply：schema 已最新时零写入、不抢写锁；
 * - 仅当 apply 触发 SQLITE_READONLY 才升级为 BEGIN IMMEDIATE 重跑；
 * - 连接初始化遇到 BUSY 家族错误按指数退避有界重试，非 BUSY 立即失败；
 * - 打开后文件身份变化视为库被替换，返回 undefined 交给调用方重建。
 */

import { statSync } from 'node:fs';

/** better-sqlite3 最小能力面（仅依赖初始化所需的执行与 PRAGMA） */
export interface SqliteExecConnection {
  /** 当前是否处于事务中 */
  readonly inTransaction: boolean;
  /** 执行 SQL（BEGIN/COMMIT/ROLLBACK 等） */
  exec(sql: string): unknown;
  /** 执行或读取 PRAGMA */
  pragma(source: string): unknown;
}

/** SQLite 错误分类 */
export type SqliteErrorKind = 'busy' | 'readonly' | 'other';

/** BUSY 家族错误码（含恢复/快照/超时变体） */
const BUSY_ERROR_CODES = new Set([
  'SQLITE_BUSY',
  'SQLITE_BUSY_RECOVERY',
  'SQLITE_BUSY_SNAPSHOT',
  'SQLITE_BUSY_TIMEOUT',
]);

/** BUSY 家族 errno（5/261/517/773） */
const BUSY_ERRNOS = new Set([5, 261, 517, 773]);

/** 只读 errno（SQLITE_READONLY） */
const READONLY_ERRNO = 8;

/** 读取错误码（统一大写；非字符串返回 undefined） */
function readErrorCode(error: Error): string | undefined {
  const raw = (error as { code?: unknown }).code;
  return typeof raw === 'string' ? raw.toUpperCase() : undefined;
}

/** 读取错误 errno */
function readErrorErrno(error: Error): number | undefined {
  const raw = (error as { errno?: unknown }).errno;
  return typeof raw === 'number' ? raw : undefined;
}

/**
 * 分类 SQLite 错误：只有 Error 实例参与识别
 *
 * @param error 捕获的未知错误
 * @returns busy / readonly / other
 */
export function classifySqliteError(error: unknown): SqliteErrorKind {
  if (!(error instanceof Error)) {
    return 'other';
  }
  const code = readErrorCode(error);
  if (code === 'SQLITE_READONLY' || code?.startsWith('SQLITE_READONLY_')) {
    return 'readonly';
  }
  if ((code && BUSY_ERROR_CODES.has(code)) || code?.startsWith('SQLITE_BUSY')) {
    return 'busy';
  }
  const errno = readErrorErrno(error);
  if (errno !== undefined && BUSY_ERRNOS.has(errno)) {
    return 'busy';
  }
  if (errno === READONLY_ERRNO) {
    return 'readonly';
  }
  return 'other';
}

/** 是否 BUSY 家族错误 */
export function isSqliteBusyError(error: unknown): boolean {
  return classifySqliteError(error) === 'busy';
}

/** 是否 query_only 触发的只读错误 */
export function isSqliteReadOnlyError(error: unknown): boolean {
  return classifySqliteError(error) === 'readonly';
}

/** 解析 PRAGMA 返回值为布尔（兼容数字/数组/对象形状） */
function parsePragmaBoolean(value: unknown): boolean {
  if (typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'number') {
    return value !== 0;
  }
  if (Array.isArray(value)) {
    return value.length > 0 ? parsePragmaBoolean(value[0]) : false;
  }
  if (value && typeof value === 'object') {
    for (const item of Object.values(value as Record<string, unknown>)) {
      return parsePragmaBoolean(item);
    }
  }
  return false;
}

/** 读取当前连接 query_only 值 */
function readQueryOnly(connection: SqliteExecConnection): boolean {
  return parsePragmaBoolean(connection.pragma('query_only'));
}

/**
 * 幂等 schema 初始化：最新 schema 零写入，需要写时才升级写事务
 *
 * @param connection SQLite 连接
 * @param apply 幂等 schema 应用逻辑
 */
export function initializeSqliteSchema(connection: SqliteExecConnection, apply: () => void): void {
  // info 已在事务中（调用方自行管理）直接执行，避免嵌套事务报错
  if (connection.inTransaction) {
    apply();
    return;
  }
  const previousQueryOnly = readQueryOnly(connection);
  connection.pragma('query_only = ON');
  try {
    connection.exec('BEGIN');
    try {
      apply();
      connection.exec('COMMIT');
      return;
    } catch (error) {
      rollbackQuietly(connection);
      if (!isSqliteReadOnlyError(error)) {
        throw error;
      }
    }
    // info 只读事务写被拒：关闭 query_only 后用 IMMEDIATE 抢写锁重跑
    connection.pragma('query_only = OFF');
    connection.exec('BEGIN IMMEDIATE');
    try {
      apply();
      connection.exec('COMMIT');
    } catch (error) {
      rollbackQuietly(connection);
      throw error;
    }
  } finally {
    connection.pragma(`query_only = ${previousQueryOnly ? 'ON' : 'OFF'}`);
  }
}

/** 回滚事务（忽略已结束/无事务的报错） */
function rollbackQuietly(connection: SqliteExecConnection): void {
  try {
    connection.exec('ROLLBACK');
  } catch {
    // info 事务可能已被驱动自动结束，忽略回滚失败
  }
}

/** 文件身份（dev:ino:birthtimeMs） */
export type SqliteFileIdentity = string | null | undefined;

/** 文件身份所需的最小 stat 形状 */
export interface SqliteFileStatLike {
  /** 设备号 */
  dev: number;
  /** inode */
  ino: number;
  /** 创建时间（毫秒） */
  birthtimeMs: number;
}

/** 默认 stat 实现 */
const DEFAULT_SQLITE_STAT = (dbPath: string): SqliteFileStatLike => statSync(dbPath);

/**
 * 读取 SQLite 文件身份
 *
 * @param dbPath 数据库文件路径
 * @param stat 注入的 stat 实现（测试用）
 * @returns 路径不存在为 null；其它 stat 失败为 undefined
 */
export function sqliteFileIdentity(
  dbPath: string,
  stat: (path: string) => SqliteFileStatLike = DEFAULT_SQLITE_STAT,
): SqliteFileIdentity {
  try {
    const info = stat(dbPath);
    return `${info.dev}:${info.ino}:${info.birthtimeMs}`;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    return code === 'ENOENT' ? null : undefined;
  }
}

/** BUSY 重试策略 */
export interface SqliteBusyRetryPolicy {
  /** 最大尝试次数（含首次；缺省 4） */
  maxAttempts?: number;
  /** 首次重试延迟毫秒（缺省 100，按 2 倍递增） */
  baseDelayMs?: number;
  /** 休眠实现（测试用） */
  sleep?: (delayMs: number) => Promise<void>;
}

/** 连接初始化入参 */
export interface InitializeSqliteConnectionInput<T> {
  /** 数据库文件路径 */
  dbPath: string;
  /** 调用方持有的打开前文件身份 */
  identity: SqliteFileIdentity;
  /** 打开或复用连接 */
  getConnection: () => SqliteExecConnection;
  /** 连接初始化逻辑 */
  initialize: (connection: SqliteExecConnection) => T | Promise<T>;
  /** BUSY 重试策略 */
  policy?: SqliteBusyRetryPolicy;
  /** 文件身份读取（测试用；缺省真实 stat） */
  stat?: (path: string) => SqliteFileStatLike;
}

/** 默认休眠实现 */
function defaultSleep(delayMs: number): Promise<void> {
  return new Promise<void>((resolve) => {
    setTimeout(resolve, delayMs);
  });
}

/** 归一重试策略 */
function normalizePolicy(policy?: SqliteBusyRetryPolicy): Required<SqliteBusyRetryPolicy> {
  return {
    maxAttempts: Math.max(1, Math.floor(policy?.maxAttempts ?? 4)),
    baseDelayMs: Math.max(0, policy?.baseDelayMs ?? 100),
    sleep: policy?.sleep ?? defaultSleep,
  };
}

/**
 * 判断文件是否已被替换（任一侧未知时不判定）
 *
 * @param expected 调用方持有身份
 * @param current 当前读取身份
 * @returns 是否已替换
 */
export function isSqliteFileReplaced(
  expected: SqliteFileIdentity,
  current: SqliteFileIdentity,
): boolean {
  if (expected === undefined || current === undefined) {
    return false;
  }
  // info 起始不存在视为新建库（首次打开即创建），不判定为替换
  if (expected === null) {
    return false;
  }
  return expected !== current;
}

/**
 * 按 BUSY 家族错误做有界指数退避执行（非 BUSY 立即抛出）
 *
 * @param task 待执行任务
 * @param policy 重试策略
 * @returns 任务结果
 */
export async function runWithSqliteBusyRetry<T>(
  task: () => T | Promise<T>,
  policy?: SqliteBusyRetryPolicy,
): Promise<T> {
  const normalized = normalizePolicy(policy);
  let attempt = 0;
  for (;;) {
    try {
      return await task();
    } catch (error) {
      // info 非 BUSY 或已达上限立即抛出，避免无界等待
      if (!isSqliteBusyError(error) || attempt + 1 >= normalized.maxAttempts) {
        throw error;
      }
      const delay = normalized.baseDelayMs * 2 ** attempt;
      attempt += 1;
      await normalized.sleep(delay);
    }
  }
}

/**
 * 初始化 SQLite 连接：文件替换返回 undefined，BUSY 有界重试
 *
 * @param input 初始化入参
 * @returns 初始化结果；文件被替换时为 undefined
 */
export async function initializeSqliteConnection<T>(
  input: InitializeSqliteConnectionInput<T>,
): Promise<T | undefined> {
  const connection = input.getConnection();
  const currentIdentity = sqliteFileIdentity(input.dbPath, input.stat);
  if (isSqliteFileReplaced(input.identity, currentIdentity)) {
    return undefined;
  }
  return runWithSqliteBusyRetry(() => input.initialize(connection), input.policy);
}
