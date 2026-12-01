// info Super-agent 领域库 schema 版本与迁移
// info 版本窗口只支持相邻一版：迁移在单事务内完成，任一步失败整体回滚，库保持旧版可读

import type { DatabaseSync } from 'node:sqlite';
import { BASE_DDL, PRAGMA_DDL, migrateColumns } from './storeSchema';

/** 当前构建写入的 schema 版本 */
export const SCHEMA_VERSION = 3;

/** 能直接迁移的最老版本；更老的库要求换一个全新的状态目录 */
export const OLDEST_SCHEMA = 2;

/** 迁移动作 */
export type MigrationStep = () => void;

/** 本次打开库时发生的版本变化 */
export interface SchemaOutcome {
  /** 打开前库中记录的版本（全新库与未记录版本的旧库为 0） */
  from: number;
  /** 打开后生效的版本 */
  to: number;
}

/**
 * 库版本过老时的提示：形状可能已无法理解，明确要求换目录而不是硬迁。
 * @param version 库中记录的版本
 * @returns 面向用户与日志的说明
 */
export function tooOld(version: number): string {
  return `Super-agent 领域库 schema ${version} 低于本版本可直接迁移的最老 schema ${OLDEST_SCHEMA}；请换一个全新的状态目录后重试`;
}

/**
 * 库版本高于本程序时的提示：直接打开会丢字段，必须升级程序。
 * @param version 库中记录的版本
 * @returns 面向用户与日志的说明
 */
export function tooNew(version: number): string {
  return `Super-agent 领域库 schema ${version} 高于本程序支持的 ${SCHEMA_VERSION}；请升级程序后再打开该状态目录`;
}

/**
 * 读库中记录的 schema 版本。
 * @param db 已打开的数据库
 * @returns 版本号；从未写入过版本号时为 0
 */
export function schemaVersionOf(db: DatabaseSync): number {
  const row = db.prepare('PRAGMA user_version').get() as { user_version?: number } | undefined;
  const version = Number(row?.user_version ?? 0);
  return Number.isFinite(version) ? version : 0;
}

/**
 * 写入 schema 版本。
 * @param db 已打开的数据库
 * @param version 目标版本
 */
export function setSchemaVersion(db: DatabaseSync, version: number): void {
  // info user_version 写在库头，随事务一同提交或回滚
  db.exec(`PRAGMA user_version = ${Math.trunc(version)}`);
}

/**
 * 判断库里是否已有领域表。
 * @param db 已打开的数据库
 * @returns 是否已有领域表
 */
export function hasDomainTables(db: DatabaseSync): boolean {
  const row = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'ticket'")
    .get() as { name?: string } | undefined;
  return row?.name === 'ticket';
}

/**
 * 执行一步迁移，失败时把记录名前置到错误信息，便于定位是哪条数据迁移失败。
 * @param record 记录标识（如 `ticket T-042`）
 * @param work 迁移动作
 * @returns 迁移动作的返回值
 */
export function step<T>(record: string, work: () => T): T {
  try {
    return work();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`${record}: ${message}`, { cause: error });
  }
}

/**
 * 在单个事务里依次执行迁移动作：任一步抛错则整体回滚。
 * @param db 已打开的数据库
 * @param steps 有序动作
 */
export function runMigration(db: DatabaseSync, steps: readonly MigrationStep[]): void {
  db.exec('BEGIN');
  try {
    for (const run of steps) {
      run();
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

/**
 * 解析 JSON 数组（不可解析时按空数组处理）。
 * @param raw 原文字段
 * @returns 数组
 */
function parseArray(raw: string | null): unknown[] {
  if (!raw) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** 跟进记录形状（迁移只关心线程键） */
interface FollowShape {
  /** 线程键 */
  thread?: unknown;
}

/**
 * 同一线程的跟进只保留最后一条。
 * @param raw 跟进字段原文
 * @returns 去重后的字段原文；无变化时返回原值
 */
function dedupeFollows(raw: string | null): string | null {
  const items = parseArray(raw).filter(
    (item): item is FollowShape => typeof item === 'object' && item !== null,
  );
  if (items.length <= 1) {
    return raw;
  }
  const byThread = new Map<string, FollowShape>();
  for (const item of items) {
    if (typeof item.thread === 'string') {
      byThread.set(item.thread, item);
    }
  }
  return byThread.size === items.length ? raw : JSON.stringify([...byThread.values()]);
}

/**
 * 答复列表按首次出现去重。
 * @param raw 答复字段原文
 * @returns 去重后的字段原文；无变化时返回原值
 */
function dedupeAnswered(raw: string | null): string | null {
  const items = parseArray(raw).filter((item): item is string => typeof item === 'string');
  const unique = [...new Set(items)];
  return unique.length === items.length ? raw : JSON.stringify(unique);
}

/**
 * 补齐回执队列序号：早期写入的回执序号为 0，而有序发送依赖序号比较。
 * @param db 已打开的数据库
 */
function backfillReplySeq(db: DatabaseSync): void {
  const maxRow = db.prepare('SELECT COALESCE(MAX(seq), 0) AS maxSeq FROM reply_receipt').get() as
    | { maxSeq?: number }
    | undefined;
  let next = Number(maxRow?.maxSeq ?? 0) || 0;
  const rows = db
    .prepare('SELECT id FROM reply_receipt WHERE seq = 0 ORDER BY at ASC, id ASC')
    .all() as unknown as Array<{ id: string }>;
  const update = db.prepare('UPDATE reply_receipt SET seq = ? WHERE id = ?');
  for (const row of rows) {
    next += 1;
    const assigned = next;
    step(`reply ${row.id}`, () => update.run(assigned, row.id));
  }
}

/**
 * 逐条规范化工单上的跟进与答复字段。
 * @param db 已打开的数据库
 */
function normalizeTickets(db: DatabaseSync): void {
  const rows = db
    .prepare('SELECT id, follows_json, answered_json FROM ticket')
    .all() as unknown as Array<{ id: string; follows_json: string | null; answered_json: string | null }>;
  const update = db.prepare('UPDATE ticket SET follows_json = ?, answered_json = ? WHERE id = ?');
  for (const row of rows) {
    step(`ticket ${row.id}`, () => {
      const follows = dedupeFollows(row.follows_json);
      const answered = dedupeAnswered(row.answered_json);
      if (follows === row.follows_json && answered === row.answered_json) {
        return;
      }
      update.run(follows, answered, row.id);
    });
  }
}

/**
 * 迁移期间可用的建表动作（补上本版本新增的表，不改动已有表数据）。
 * @param db 已打开的数据库
 */
function ensureTables(db: DatabaseSync): void {
  db.exec(BASE_DDL);
}

/**
 * 从最老可迁移版本升到当前版本的迁移动作：补表、补列、补回执序号、去重跟进与答复。
 * @param db 已打开的数据库
 * @returns 有序动作
 */
function stepsToCurrent(db: DatabaseSync): MigrationStep[] {
  return [
    () => step('the schema tables', () => ensureTables(db)),
    () => step('the schema columns', () => migrateColumns(db)),
    () => backfillReplySeq(db),
    () => normalizeTickets(db),
  ];
}

/**
 * 打开领域库的表结构：建表 + 版本校验 + 按需迁移。
 * @param db 已打开的数据库
 * @returns 版本变化
 */
export function openSchema(db: DatabaseSync): SchemaOutcome {
  // info 连接级 PRAGMA 必须在事务外先执行
  db.exec(PRAGMA_DDL);
  const recorded = schemaVersionOf(db);
  if (recorded > SCHEMA_VERSION) {
    throw new Error(tooNew(recorded));
  }
  // info 先判断是否已有领域表，再建表；建表全部 IF NOT EXISTS，老库只补新表
  const tables = hasDomainTables(db);
  db.exec(BASE_DDL);
  if (!tables) {
    // info 全新库：直接打上当前版本
    setSchemaVersion(db, SCHEMA_VERSION);
    return { from: recorded, to: SCHEMA_VERSION };
  }
  // info 有表但没记录版本号：本仓库引入版本号之前写下的库，按最老可迁移版本接管
  const from = recorded === 0 ? OLDEST_SCHEMA : recorded;
  if (from < OLDEST_SCHEMA) {
    throw new Error(tooOld(from));
  }
  if (from === SCHEMA_VERSION) {
    return { from, to: from };
  }
  runMigration(db, [...stepsToCurrent(db), () => setSchemaVersion(db, SCHEMA_VERSION)]);
  return { from: recorded, to: SCHEMA_VERSION };
}
