import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import path from 'path';

import { DATABASE_PATH } from '../../config/folderAssets';
import { isDevelopment } from '../../config/config';

const dbBaseName = isDevelopment ? 'dev_database.sqlite' : 'database.sqlite';

let _sqlite: Database.Database | null = null;
let _db: ReturnType<typeof drizzle> | null = null;

/**
 * 获取 Drizzle ORM 数据库实例（惰性初始化）
 * 与 KnexDatabase 共享同一个 SQLite 文件
 */
export function getDb() {
  if (!_db) {
    _sqlite = new Database(path.join(DATABASE_PATH, dbBaseName));
    _sqlite.pragma('journal_mode = WAL');
    _sqlite.pragma('foreign_keys = ON');
    _db = drizzle(_sqlite);
  }
  return _db;
}

/**
 * 执行写事务（同步，better-sqlite3 无异步 I/O）
 * 用法：withWriteTx((tx) => { ... })
 */
export function withWriteTx<T>(fn: (tx: ReturnType<typeof getDb>) => T): T {
  const db = getDb();
  return db.transaction(fn as never, { behavior: 'immediate' });
}

/**
 * 关闭数据库连接（应用退出时调用）
 */
export function closeDb(): void {
  if (_sqlite) {
    _sqlite.close();
    _sqlite = null;
    _db = null;
  }
}