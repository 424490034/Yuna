import path from 'node:path';
import fs from 'node:fs';
import { createRequire } from 'node:module';

/** SQLite 执行结果 */
export interface SqliteRunResult {
  /** 变更行数 */
  changes: number;
  /** 自增主键 */
  lastInsertRowid: number;
}

/** SQLite 语句 */
export interface SqliteStatement {
  /** 执行写入 */
  run(...params: unknown[]): SqliteRunResult;
  /** 查询单行 */
  get(...params: unknown[]): Record<string, unknown> | undefined;
  /** 查询多行 */
  all(...params: unknown[]): Array<Record<string, unknown>>;
}

/** SQLite 数据库 */
export interface SqliteDatabase {
  /** 执行多条 SQL */
  exec(sql: string): void;
  /** 预编译语句 */
  prepare(sql: string): SqliteStatement;
  /** 关闭数据库 */
  close(): void;
}

/** SQLite 打开结果 */
export interface SqliteOpenResult {
  /** 数据库实例，失败时为 null */
  db: SqliteDatabase | null;
  /** 驱动名称 */
  driver: string;
  /** 失败原因 */
  error: string;
}

/** 数据库构造器 */
type DatabaseConstructor = new (file: string) => unknown;

/** 当前模块的 require */
const requireFromHere = createRequire(__filename);

/**
 * 判断值是否为普通对象
 * @param value 待判断值
 * @returns 是否对象
 */
const isObject = (value: unknown): value is Record<string, unknown> => {
  return typeof value === 'object' && value !== null;
};

/**
 * 读取对象字段
 * @param value 原始值
 * @param key 字段名
 * @returns 字段值
 */
const readField = (value: unknown, key: string): unknown => {
  return isObject(value) ? value[key] : undefined;
};

/**
 * 安全转换数字
 * @param value 原始值
 * @returns 数字
 */
const toNumber = (value: unknown): number => {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Number.isSafeInteger(value) ? value : Math.trunc(value);
  }
  if (typeof value === 'bigint') {
    const numeric = Number(value);
    return Number.isSafeInteger(numeric) ? numeric : 0;
  }
  return 0;
};

/**
 * 归一化 SQL 参数
 * @param value 原始参数
 * @returns 可绑定参数
 */
const normalizeParam = (
  value: unknown,
): string | number | bigint | null => {
  if (typeof value === 'boolean') {
    return value ? 1 : 0;
  }
  if (
    value === null ||
    value === undefined ||
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'bigint'
  ) {
    return value === undefined ? null : (value as string | number | bigint | null);
  }
  return JSON.stringify(value);
};

/**
 * 归一化查询行
 * @param row 原始行
 * @returns 普通对象
 */
const normalizeRow = (
  row: unknown,
): Record<string, unknown> => {
  if (!isObject(row)) {
    return {};
  }
  return { ...row };
};

/**
 * 包装语句
 * @param statement 原生语句
 * @returns 统一语句
 */
const wrapStatement = (statement: unknown): SqliteStatement => {
  return {
    run: (...params: unknown[]): SqliteRunResult => {
      const raw = isObject(statement) ? statement.run : undefined;
      const result =
        typeof raw === 'function'
          ? raw.apply(statement, params.map(normalizeParam))
          : undefined;
      return {
        changes: toNumber(readField(result, 'changes')),
        lastInsertRowid: toNumber(readField(result, 'lastInsertRowid')),
      };
    },
    get: (...params: unknown[]): Record<string, unknown> | undefined => {
      const raw = isObject(statement) ? statement.get : undefined;
      if (typeof raw !== 'function') {
        return undefined;
      }
      const row = raw.apply(statement, params.map(normalizeParam));
      return row === undefined ? undefined : normalizeRow(row);
    },
    all: (...params: unknown[]): Array<Record<string, unknown>> => {
      const raw = isObject(statement) ? statement.all : undefined;
      if (typeof raw !== 'function') {
        return [];
      }
      const rows = raw.apply(statement, params.map(normalizeParam));
      return Array.isArray(rows) ? rows.map(normalizeRow) : [];
    },
  };
};

/**
 * 包装数据库
 * @param db 原生数据库
 * @returns 统一数据库
 */
const wrapDatabase = (db: unknown): SqliteDatabase => {
  const rawExec = isObject(db) ? db.exec : undefined;
  const rawPrepare = isObject(db) ? db.prepare : undefined;
  const rawClose = isObject(db) ? db.close : undefined;
  if (typeof rawExec !== 'function' || typeof rawPrepare !== 'function') {
    throw new Error('SQLite 驱动接口不兼容');
  }
  return {
    exec: (sql: string): void => {
      rawExec.call(db, sql);
    },
    prepare: (sql: string): SqliteStatement => {
      return wrapStatement(rawPrepare.call(db, sql));
    },
    close: (): void => {
      if (typeof rawClose === 'function') {
        rawClose.call(db);
      }
    },
  };
};

/**
 * 从模块读取数据库构造器
 * @param module 模块对象
 * @param driver 驱动名称
 * @returns 构造器
 */
const resolveConstructor = (
  module: unknown,
  driver: 'better-sqlite3' | 'node:sqlite',
): DatabaseConstructor | null => {
  if (driver === 'node:sqlite') {
    const candidate = readField(module, 'DatabaseSync');
    return typeof candidate === 'function'
      ? (candidate as DatabaseConstructor)
      : null;
  }
  const fallback = readField(module, 'default');
  const candidate = typeof module === 'function' ? module : fallback;
  return typeof candidate === 'function'
    ? (candidate as DatabaseConstructor)
    : null;
};

/**
 * 确保数据库目录存在
 * @param filePath 数据库路径
 */
const ensureParentDirectory = (filePath: string): void => {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
};

/**
 * 收紧数据库及 WAL 文件权限
 * @param filePath 数据库路径
 */
const tightenDatabasePermissions = (filePath: string): void => {
  if (process.platform === 'win32') {
    return;
  }
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      fs.chmodSync(`${filePath}${suffix}`, 0o600);
    } catch {
      // 文件尚未创建或文件系统不支持 chmod 时忽略
    }
  }
};

/**
 * 打开 SQLite 数据库
 * 优先 better-sqlite3，ABI 不匹配时回退 Node 内置 SQLite
 * @param filePath 数据库路径
 * @returns 打开结果
 */
export const openSqliteDatabase = (filePath: string): SqliteOpenResult => {
  try {
    ensureParentDirectory(filePath);
  } catch (error) {
    return {
      db: null,
      driver: 'none',
      error: error instanceof Error ? error.message : String(error),
    };
  }

  const candidates: Array<{
    driver: 'better-sqlite3' | 'node:sqlite';
    load: () => unknown;
  }> = [
    {
      driver: 'better-sqlite3',
      load: () => requireFromHere('better-sqlite3'),
    },
    {
      driver: 'node:sqlite',
      load: () => requireFromHere('node:sqlite'),
    },
  ];
  const errors: string[] = [];

  for (const candidate of candidates) {
    let raw: unknown = null;
    try {
      const module = candidate.load();
      const Constructor = resolveConstructor(module, candidate.driver);
      if (!Constructor) {
        throw new Error('未找到数据库构造器');
      }
      raw = new Constructor(filePath);
      const db = wrapDatabase(raw);
      db.exec('PRAGMA journal_mode = WAL;');
      db.exec('PRAGMA synchronous = NORMAL;');
      db.exec('PRAGMA busy_timeout = 3000;');
      tightenDatabasePermissions(filePath);
      return { db, driver: candidate.driver, error: '' };
    } catch (error) {
      if (raw && isObject(raw) && typeof raw.close === 'function') {
        try {
          raw.close.call(raw);
        } catch {
          // 关闭失败时忽略，继续尝试下一个驱动
        }
      }
      const message = error instanceof Error ? error.message : String(error);
      errors.push(`${candidate.driver}: ${message}`);
    }
  }

  return {
    db: null,
    driver: 'none',
    error: errors.join('; '),
  };
};

/** 事务嵌套深度 */
const transactionDepth = new WeakMap<SqliteDatabase, number>();

/**
 * 在事务中执行操作
 * 嵌套调用使用 SAVEPOINT，保证内层失败不影响外层结构
 * @param db 数据库
 * @param operation 操作
 * @returns 操作结果
 */
export const runInTransaction = <T>(
  db: SqliteDatabase,
  operation: () => T,
): T => {
  const depth = transactionDepth.get(db) ?? 0;
  const savepoint = `headless_sp_${depth}`;
  if (depth === 0) {
    db.exec('BEGIN IMMEDIATE;');
  } else {
    db.exec(`SAVEPOINT ${savepoint};`);
  }
  transactionDepth.set(db, depth + 1);
  try {
    const result = operation();
    if (depth === 0) {
      db.exec('COMMIT;');
    } else {
      db.exec(`RELEASE ${savepoint};`);
    }
    return result;
  } catch (error) {
    try {
      if (depth === 0) {
        db.exec('ROLLBACK;');
      } else {
        db.exec(`ROLLBACK TO ${savepoint}; RELEASE ${savepoint};`);
      }
    } catch {
      // 回滚失败时保留原始异常
    }
    throw error;
  } finally {
    transactionDepth.set(db, depth);
  }
};
