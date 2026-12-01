// info Super-agent 存储预编译语句集中定义（打开库时一次性创建，运行期复用）

import type { DatabaseSync } from 'node:sqlite';

/** 预编译语句集合 */
export interface SuperAgentStatements {
  /** 插入 Trigger（幂等） */
  insert: ReturnType<DatabaseSync['prepare']>;
  /** 按 id 取 Trigger */
  get: ReturnType<DatabaseSync['prepare']>;
  /** 按 Thread 取 Trigger */
  byThread: ReturnType<DatabaseSync['prepare']>;
  /** 列出全部 Trigger（评估驱动拾取用） */
  all: ReturnType<DatabaseSync['prepare']>;
  /** 更新 Trigger 处置去向 */
  markDisposition: ReturnType<DatabaseSync['prepare']>;
  /** 写入或覆盖订阅 */
  upsertSub: ReturnType<DatabaseSync['prepare']>;
  /** 删除订阅 */
  deleteSub: ReturnType<DatabaseSync['prepare']>;
  /** 按 Thread 列订阅 */
  subsByThread: ReturnType<DatabaseSync['prepare']>;
  /** 按工单列订阅 */
  subsByTicket: ReturnType<DatabaseSync['prepare']>;
  /** 列出全部订阅 */
  subsAll: ReturnType<DatabaseSync['prepare']>;
  /** 插入交回记录 */
  insertHandback: ReturnType<DatabaseSync['prepare']>;
  /** 查询交回是否存在 */
  hasHandback: ReturnType<DatabaseSync['prepare']>;
  /** 按 Trigger 列交回记录 */
  handbacksByTrigger: ReturnType<DatabaseSync['prepare']>;
  /** 统计某时刻之后按处置去向的数量 */
  countByDispositionSince: ReturnType<DatabaseSync['prepare']>;
}

/**
 * 创建全部预编译语句。
 * @param db 已打开的数据库
 * @returns 语句集合
 */
export function createStatements(db: DatabaseSync): SuperAgentStatements {
  return {
    insert: db.prepare(
      `INSERT INTO trigger_row
       (id, source, source_id, actor, human, object_id, thread_key, preview, at, payload, disposition, filter_code, node_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO NOTHING`,
    ),
    get: db.prepare('SELECT * FROM trigger_row WHERE id = ?'),
    byThread: db.prepare('SELECT * FROM trigger_row WHERE thread_key = ? ORDER BY at DESC'),
    all: db.prepare('SELECT * FROM trigger_row ORDER BY at ASC'),
    markDisposition: db.prepare('UPDATE trigger_row SET disposition = ?, filter_code = ? WHERE id = ?'),
    upsertSub: db.prepare(
      `INSERT INTO subscription (thread_key, ticket_id, own, context, at, node_id)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(thread_key, ticket_id) DO UPDATE SET
         own = excluded.own,
         context = excluded.context,
         at = excluded.at,
         node_id = excluded.node_id`,
    ),
    deleteSub: db.prepare('DELETE FROM subscription WHERE thread_key = ? AND ticket_id = ?'),
    subsByThread: db.prepare('SELECT * FROM subscription WHERE thread_key = ? ORDER BY at ASC'),
    subsByTicket: db.prepare('SELECT * FROM subscription WHERE ticket_id = ? ORDER BY at ASC'),
    subsAll: db.prepare('SELECT * FROM subscription ORDER BY at ASC'),
    insertHandback: db.prepare(
      `INSERT INTO handback (ticket_id, trigger_id, reason, at, node_id)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(ticket_id, trigger_id) DO NOTHING`,
    ),
    hasHandback: db.prepare('SELECT 1 AS hit FROM handback WHERE ticket_id = ? AND trigger_id = ?'),
    handbacksByTrigger: db.prepare('SELECT * FROM handback WHERE trigger_id = ? ORDER BY at ASC'),
    countByDispositionSince: db.prepare(
      'SELECT disposition AS disposition, COUNT(*) AS total FROM trigger_row WHERE at >= ? GROUP BY disposition',
    ),
  };
}
