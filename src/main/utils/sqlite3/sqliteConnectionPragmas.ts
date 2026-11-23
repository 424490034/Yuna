/**
 * sqliteConnectionPragmas — SQLite 连接级 PRAGMA 统一入口
 *
 * 口径：
 * - WAL + NORMAL 兼顾读写并发与可靠性；
 * - busy_timeout 降低短时锁冲突直接报错；
 * - 外键约束随连接开启；
 * - 由连接池 afterCreate 逐连接应用，避免多连接下只对单连接生效。
 */

// 连接级 PRAGMA 需要的最小能力：better-sqlite3 的 pragma 方法
export interface SqlitePragmaConnection {
  // 执行 PRAGMA 语句
  pragma(statement: string): unknown;
}

// 统一忙等待时间（毫秒）
export const SQLITE_BUSY_TIMEOUT_MS = 10000;

// 连接建立时应用的 PRAGMA 列表（先设忙等待，再切 WAL，避免并发建连时锁冲突）
export const SQLITE_CONNECTION_PRAGMAS = [
  `busy_timeout = ${SQLITE_BUSY_TIMEOUT_MS}`,
  'journal_mode = WAL',
  'synchronous = NORMAL',
  'foreign_keys = ON',
] as const;

/**
 * 对单个连接应用统一 PRAGMA
 *
 * @param connection better-sqlite3 连接
 */
export function applySqliteConnectionPragmas(connection: SqlitePragmaConnection): void {
  for (const statement of SQLITE_CONNECTION_PRAGMAS) {
    connection.pragma(statement);
  }
}

// 连接池 afterCreate 完成回调
export type SqliteAfterCreateDone = (error: Error | null, connection: SqlitePragmaConnection) => void;

/**
 * 构造连接池 afterCreate：新连接创建后立即应用统一 PRAGMA
 *
 * @returns afterCreate 回调
 */
export function createSqliteAfterCreate(): (
  connection: SqlitePragmaConnection,
  done: SqliteAfterCreateDone,
) => void {
  return (connection, done) => {
    try {
      applySqliteConnectionPragmas(connection);
      done(null, connection);
    } catch (error) {
      done(error instanceof Error ? error : new Error(String(error)), connection);
    }
  };
}
