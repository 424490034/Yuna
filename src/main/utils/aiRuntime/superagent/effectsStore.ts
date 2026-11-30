// info Effects 队列表读写：effect 表的全部 SQL 集中于此，与 effectsCore 的调度逻辑分开维护

import type { DatabaseSync } from 'node:sqlite';

/** 一行待执行副作用 */
export interface EffectRow {
  /** 幂等键（同 kind 同 key 只有一行） */
  key: string;
  /** 载荷（JSON） */
  value: string;
  /** 队列位置（更新载荷不改位置） */
  seq: number;
  /** 载荷更新计数（防运行中的尝试删掉新载荷） */
  generation: number;
  /** 失败次数 */
  attempts: number;
  /** 下次可执行时刻（毫秒） */
  due: number;
  /** 首次入队时刻（ISO） */
  since: string;
}

/** 某 kind 的汇总统计（健康上报用） */
export interface EffectStats {
  /** 等待中行数 */
  waiting: number;
  /** 最早入队时刻 */
  since?: string;
  /** 最大失败次数 */
  attempts: number;
  /** 最近一条失败的错因 */
  error?: string;
}

/** Effects 存储句柄 */
export interface EffectsStore {
  /** 读当前最大队列序号（重启后续号） */
  maxSeq(): number;
  /** 入队（同 kind+key 合并：载荷更新、代数递增、失败清零、位置不变） */
  enqueue(row: { kind: string; key: string; value: string; seq: number; due: number; since: string }): void;
  /** 列出某 kind 可执行行（有序 kind 只取最老一行） */
  listReady(kind: string, now: number, limit: number, ordered: boolean): EffectRow[];
  /** 按 kind+key+seq+generation 精确删除（成功） */
  deleteExact(kind: string, key: string, seq: number, generation: number): void;
  /** 按 kind+key+seq+generation 精确改到期时刻（Later 延后） */
  reschedule(kind: string, key: string, seq: number, generation: number, due: number): void;
  /** 按 kind+key+seq+generation 精确记一次失败 */
  fail(
    kind: string,
    key: string,
    seq: number,
    generation: number,
    error: string,
    due: number,
  ): void;
  /** 删除某行（取消） */
  cancel(kind: string, key: string): void;
  /** 是否还有某 kind 的待执行行 */
  pending(kind: string, key?: string): boolean;
  /** 某 kind 的汇总统计 */
  stats(kind: string): EffectStats;
}

/** 行映射 */
interface RowShape {
  key: string;
  value: string;
  seq: number;
  generation: number;
  attempts: number;
  due: number;
  since: string;
}

/**
 * 创建 Effects 存储。
 * @param db 已打开的数据库
 * @returns 存储句柄
 */
export function createEffectsStore(db: DatabaseSync): EffectsStore {
  const stmts = {
    maxSeq: db.prepare('SELECT IFNULL(MAX(seq), 0) AS seq FROM effect'),
    enqueue: db.prepare(
      `INSERT INTO effect (kind, key, value, seq, generation, attempts, error, due, since, node_id)
       VALUES (?, ?, ?, ?, 0, 0, '', ?, ?, 'local')
       ON CONFLICT(kind, key) DO UPDATE SET
         value = excluded.value,
         generation = generation + 1,
         attempts = 0,
         error = '',
         due = excluded.due`,
    ),
    readyOrdered: db.prepare(
      'SELECT key, value, seq, generation, attempts, due, since FROM effect WHERE kind = ? ORDER BY seq ASC LIMIT 1',
    ),
    readyUnordered: db.prepare(
      `SELECT key, value, seq, generation, attempts, due, since FROM effect
       WHERE kind = ? AND due <= ? ORDER BY seq ASC LIMIT ?`,
    ),
    deleteExact: db.prepare(
      'DELETE FROM effect WHERE kind = ? AND key = ? AND seq = ? AND generation = ?',
    ),
    reschedule: db.prepare(
      'UPDATE effect SET due = ? WHERE kind = ? AND key = ? AND seq = ? AND generation = ?',
    ),
    fail: db.prepare(
      `UPDATE effect SET attempts = attempts + 1, error = ?, due = ?
       WHERE kind = ? AND key = ? AND seq = ? AND generation = ?`,
    ),
    cancel: db.prepare('DELETE FROM effect WHERE kind = ? AND key = ?'),
    pendingKind: db.prepare('SELECT 1 AS hit FROM effect WHERE kind = ? LIMIT 1'),
    pendingKey: db.prepare('SELECT 1 AS hit FROM effect WHERE kind = ? AND key = ? LIMIT 1'),
    stats: db.prepare(
      `SELECT COUNT(*) AS waiting, MIN(since) AS since, MAX(attempts) AS attempts
       FROM effect WHERE kind = ?`,
    ),
    lastError: db.prepare(
      'SELECT error FROM effect WHERE kind = ? AND attempts > 0 ORDER BY seq DESC LIMIT 1',
    ),
  };

  return {
    maxSeq(): number {
      const row = stmts.maxSeq.get() as { seq?: number } | undefined;
      const value = Number(row?.seq ?? 0);
      return Number.isFinite(value) && value > 0 ? value : 0;
    },

    enqueue(row): void {
      stmts.enqueue.run(row.kind, row.key, row.value, row.seq, row.due, row.since);
    },

    listReady(kind: string, now: number, limit: number, ordered: boolean): EffectRow[] {
      const rows = (
        ordered
          ? stmts.readyOrdered.all(kind)
          : stmts.readyUnordered.all(kind, now, limit)
      ) as unknown as RowShape[];
      return rows.map((row) => ({ ...row }));
    },

    deleteExact(kind, key, seq, generation): void {
      stmts.deleteExact.run(kind, key, seq, generation);
    },

    reschedule(kind, key, seq, generation, due): void {
      stmts.reschedule.run(due, kind, key, seq, generation);
    },

    fail(kind, key, seq, generation, error, due): void {
      stmts.fail.run(error, due, kind, key, seq, generation);
    },

    cancel(kind, key): void {
      stmts.cancel.run(kind, key);
    },

    pending(kind: string, key?: string): boolean {
      return key === undefined ? Boolean(stmts.pendingKind.get(kind)) : Boolean(stmts.pendingKey.get(kind, key));
    },

    stats(kind: string): EffectStats {
      const row = stmts.stats.get(kind) as
        | { waiting?: number; since?: string | null; attempts?: number | null }
        | undefined;
      const errorRow = stmts.lastError.get(kind) as { error?: string } | undefined;
      return {
        waiting: Number(row?.waiting ?? 0),
        ...(row?.since ? { since: row.since } : {}),
        attempts: Number(row?.attempts ?? 0),
        ...(errorRow?.error ? { error: errorRow.error } : {}),
      };
    },
  };
}
