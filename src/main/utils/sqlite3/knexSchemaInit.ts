/**
 * knexSchemaInit — knex 连接上的幂等 schema 初始化
 *
 * 口径：
 * - 版本未变时直接返回，避免每次启动重复执行迁移/补列；
 * - 版本落后时执行调用方 apply（内部仍按幂等建表/补列实现）；
 * - BUSY 家族错误按指数退避有界重试，非 BUSY 立即失败；
 * - 初始化前后校验库文件身份，文件被替换时返回 replaced 交给调用方重建。
 */

import type { Knex } from 'knex';
import {
  isSqliteFileReplaced,
  runWithSqliteBusyRetry,
  sqliteFileIdentity,
  type SqliteBusyRetryPolicy,
  type SqliteFileIdentity,
  type SqliteFileStatLike,
} from './sqliteSchemaCore';
import { quoteSqliteIdentifier } from './sqliteKnexCore';

/** schema 版本表名 */
export const KNEX_SCHEMA_META_TABLE = 'schema_meta';

/** schema 版本记录键 */
export const KNEX_SCHEMA_VERSION_KEY = 'knex_schema_version';

/** 初始化结果：已应用 / 已是最新 / 文件被替换 */
export type KnexSchemaInitOutcome = 'applied' | 'current' | 'replaced';

/** 初始化入参 */
export interface InitializeKnexSchemaInput {
  /** knex 连接 */
  db: Knex;
  /** 目标 schema 版本号（每次结构变更新增，调用方负责递增） */
  version: number;
  /** 幂等迁移逻辑（建表/补列/补索引） */
  apply: () => Promise<void> | void;
  /** 数据库文件路径（提供时启用文件替换检测） */
  dbPath?: string;
  /** 调用方预先读取的文件身份（缺省不检测） */
  identity?: SqliteFileIdentity;
  /** BUSY 重试策略 */
  policy?: SqliteBusyRetryPolicy;
  /** 文件身份读取（测试注入；缺省真实 stat） */
  stat?: (path: string) => SqliteFileStatLike;
}

/** 版本表建表语句（幂等） */
const CREATE_SCHEMA_META_SQL = `CREATE TABLE IF NOT EXISTS ${quoteSqliteIdentifier(
  KNEX_SCHEMA_META_TABLE,
)} (
  ${quoteSqliteIdentifier('meta_key')} TEXT NOT NULL PRIMARY KEY,
  ${quoteSqliteIdentifier('meta_value')} TEXT NOT NULL,
  ${quoteSqliteIdentifier('updated_at')} INTEGER NOT NULL
)`;

/** 把 knex.raw 的返回统一成行数组（兼容直接数组与 rows 包裹两种形态） */
function rawRows(raw: unknown): Record<string, unknown>[] {
  if (Array.isArray(raw)) {
    return raw.filter(
      (item): item is Record<string, unknown> =>
        item !== null && typeof item === 'object' && !Array.isArray(item),
    );
  }
  if (raw && typeof raw === 'object') {
    const wrapped = (raw as { rows?: unknown }).rows;
    if (Array.isArray(wrapped)) {
      return rawRows(wrapped);
    }
  }
  return [];
}

/**
 * 读取已记录 schema 版本（缺失或非法按 0）
 *
 * @param db knex 连接
 * @returns 版本号
 */
export async function readKnexSchemaVersion(db: Knex): Promise<number> {
  const raw = await db.raw(
    `SELECT ${quoteSqliteIdentifier('meta_value')} FROM ${quoteSqliteIdentifier(
      KNEX_SCHEMA_META_TABLE,
    )} WHERE ${quoteSqliteIdentifier('meta_key')} = ? LIMIT 1`,
    [KNEX_SCHEMA_VERSION_KEY],
  );
  const value = Number(rawRows(raw)[0]?.meta_value);
  return Number.isFinite(value) ? Math.trunc(value) : 0;
}

/**
 * 写入 schema 版本（幂等 upsert）
 *
 * @param db knex 连接
 * @param version 版本号
 */
export async function writeKnexSchemaVersion(db: Knex, version: number): Promise<void> {
  await db.raw(
    `INSERT INTO ${quoteSqliteIdentifier(KNEX_SCHEMA_META_TABLE)} (
      ${quoteSqliteIdentifier('meta_key')},
      ${quoteSqliteIdentifier('meta_value')},
      ${quoteSqliteIdentifier('updated_at')}
    ) VALUES (?, ?, ?)
    ON CONFLICT(${quoteSqliteIdentifier('meta_key')}) DO UPDATE SET
      ${quoteSqliteIdentifier('meta_value')} = excluded.${quoteSqliteIdentifier('meta_value')},
      ${quoteSqliteIdentifier('updated_at')} = excluded.${quoteSqliteIdentifier('updated_at')}`,
    [KNEX_SCHEMA_VERSION_KEY, String(version), Date.now()],
  );
}

/**
 * 执行 knex schema 初始化（版本门 + BUSY 有界重试 + 文件替换检测）
 *
 * @param input 初始化入参
 * @returns 初始化结果
 */
export async function initializeKnexSchema(
  input: InitializeKnexSchemaInput,
): Promise<KnexSchemaInitOutcome> {
  /** 调用方持有的文件身份（未提供路径时不检测） */
  const expectedIdentity = input.identity;
  /** 初始化开始时的文件身份 */
  const startIdentity = input.dbPath
    ? sqliteFileIdentity(input.dbPath, input.stat)
    : undefined;
  if (isSqliteFileReplaced(expectedIdentity, startIdentity)) {
    return 'replaced';
  }
  /** 本次是否真正执行了迁移 */
  let applied = false;
  /** 迁移过程中库文件是否被替换 */
  let replaced = false;
  await runWithSqliteBusyRetry(async () => {
    await input.db.raw(CREATE_SCHEMA_META_SQL);
    const storedVersion = await readKnexSchemaVersion(input.db);
    // info 版本未落后：直接跳过迁移，保持启动零额外结构写入
    if (storedVersion >= input.version) {
      applied = false;
      return;
    }
    // info 迁移前再次校验，避免对已被替换的活动库写入
    const currentIdentity = input.dbPath
      ? sqliteFileIdentity(input.dbPath, input.stat)
      : undefined;
    if (isSqliteFileReplaced(expectedIdentity, currentIdentity)) {
      replaced = true;
      return;
    }
    await input.apply();
    await writeKnexSchemaVersion(input.db, input.version);
    applied = true;
  }, input.policy);
  if (replaced) {
    return 'replaced';
  }
  return applied ? 'applied' : 'current';
}
