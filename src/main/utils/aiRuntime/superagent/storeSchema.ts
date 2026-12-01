// info Super-agent 存储模式：DDL、行类型与行到记录的映射
// info 与 storeCore 分开维护，便于表结构演进时只改动本文件

import type { HandbackRow, SubscriptionRecord, TriggerDisposition, TriggerRecord } from './storeCore';

/** 连接级 PRAGMA（不能放在事务内，打开库时先执行） */
export const PRAGMA_DDL = `
PRAGMA journal_mode=WAL;
PRAGMA synchronous=NORMAL;
PRAGMA busy_timeout=5000;
`;

/** 基础 DDL：Trigger / Thread / 订阅 / 交回 / 工单 / 决定 / 评估 / 回执 / 派发记录（含 node_id 预留列） */
export const BASE_DDL = `
CREATE TABLE IF NOT EXISTS trigger_row (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL,
  source_id TEXT NOT NULL,
  actor TEXT NOT NULL,
  human INTEGER NOT NULL,
  object_id TEXT NOT NULL,
  thread_key TEXT NOT NULL,
  preview TEXT NOT NULL,
  at TEXT NOT NULL,
  payload TEXT NOT NULL,
  disposition TEXT NOT NULL,
  filter_code TEXT,
  node_id TEXT NOT NULL DEFAULT 'local'
);
CREATE INDEX IF NOT EXISTS idx_trigger_thread ON trigger_row(thread_key, at DESC);
CREATE INDEX IF NOT EXISTS idx_trigger_node ON trigger_row(node_id);
CREATE TABLE IF NOT EXISTS thread_row (
  key TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  state TEXT NOT NULL,
  last_at TEXT NOT NULL,
  poll_error TEXT,
  node_id TEXT NOT NULL DEFAULT 'local'
);
CREATE INDEX IF NOT EXISTS idx_thread_node ON thread_row(node_id);
CREATE TABLE IF NOT EXISTS subscription (
  thread_key TEXT NOT NULL,
  ticket_id TEXT NOT NULL,
  own INTEGER NOT NULL DEFAULT 0,
  context INTEGER NOT NULL DEFAULT 0,
  at INTEGER NOT NULL,
  node_id TEXT NOT NULL DEFAULT 'local',
  PRIMARY KEY (thread_key, ticket_id)
);
CREATE INDEX IF NOT EXISTS idx_sub_by_ticket ON subscription(ticket_id);
CREATE INDEX IF NOT EXISTS idx_sub_by_thread ON subscription(thread_key);
CREATE TABLE IF NOT EXISTS handback (
  ticket_id TEXT NOT NULL,
  trigger_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  at INTEGER NOT NULL,
  node_id TEXT NOT NULL DEFAULT 'local',
  PRIMARY KEY (ticket_id, trigger_id)
);
CREATE INDEX IF NOT EXISTS idx_handback_trigger ON handback(trigger_id);
CREATE TABLE IF NOT EXISTS ticket (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  decision_id TEXT NOT NULL,
  origin_json TEXT NOT NULL,
  mandate_json TEXT NOT NULL,
  execution_json TEXT,
  inputs_json TEXT NOT NULL,
  assignments_json TEXT NOT NULL,
  undelivered_json TEXT NOT NULL,
  delivery_json TEXT,
  attention_json TEXT,
  follows_json TEXT,
  answered_json TEXT,
  ended_json TEXT,
  created_at TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  node_id TEXT NOT NULL DEFAULT 'local'
);
CREATE INDEX IF NOT EXISTS idx_ticket_open ON ticket(ended_json) WHERE ended_json IS NULL;
CREATE INDEX IF NOT EXISTS idx_ticket_updated ON ticket(updated_at DESC);
CREATE TABLE IF NOT EXISTS ticket_session (
  ticket_id TEXT PRIMARY KEY,
  worker_session_id TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS decision (
  id TEXT PRIMARY KEY,
  thread_key TEXT NOT NULL,
  eval_id TEXT NOT NULL,
  trigger_ids_json TEXT NOT NULL,
  kind TEXT NOT NULL,
  reason_json TEXT NOT NULL,
  strength TEXT NOT NULL,
  policy_version TEXT NOT NULL,
  ticket_id TEXT,
  mandate_json TEXT,
  audit_json TEXT,
  dismissed INTEGER NOT NULL DEFAULT 0,
  at TEXT NOT NULL,
  node_id TEXT NOT NULL DEFAULT 'local'
);
CREATE INDEX IF NOT EXISTS idx_decision_thread ON decision(thread_key, at DESC);
CREATE INDEX IF NOT EXISTS idx_decision_kind ON decision(kind, at DESC);
CREATE TABLE IF NOT EXISTS eval_row (
  id TEXT PRIMARY KEY,
  thread_key TEXT NOT NULL,
  trigger_ids_json TEXT NOT NULL,
  primary_trigger_id TEXT,
  strength TEXT NOT NULL,
  actor_json TEXT NOT NULL,
  basis_json TEXT NOT NULL,
  policy_version TEXT NOT NULL,
  started_at TEXT NOT NULL,
  deadline TEXT NOT NULL,
  delivered_at TEXT,
  expired_count INTEGER NOT NULL DEFAULT 0,
  node_id TEXT NOT NULL DEFAULT 'local'
);
CREATE INDEX IF NOT EXISTS idx_eval_thread ON eval_row(thread_key);
CREATE TABLE IF NOT EXISTS thread_eval_state (
  thread_key TEXT PRIMARY KEY,
  pending_json TEXT NOT NULL,
  expired INTEGER NOT NULL DEFAULT 0,
  last_at TEXT
);
CREATE TABLE IF NOT EXISTS service_health (
  name TEXT PRIMARY KEY,
  state TEXT NOT NULL,
  detail TEXT,
  at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS reply_receipt (
  id TEXT PRIMARY KEY,
  ticket_id TEXT,
  conversation TEXT NOT NULL,
  purpose TEXT NOT NULL,
  text TEXT NOT NULL DEFAULT '',
  seq INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  discarded TEXT,
  at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_receipt_waiting ON reply_receipt(status, at);
CREATE TABLE IF NOT EXISTS kv (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS effect (
  kind TEXT NOT NULL,
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  seq INTEGER NOT NULL,
  generation INTEGER NOT NULL DEFAULT 0,
  attempts INTEGER NOT NULL DEFAULT 0,
  error TEXT NOT NULL DEFAULT '',
  due INTEGER NOT NULL,
  since TEXT NOT NULL,
  node_id TEXT NOT NULL DEFAULT 'local',
  PRIMARY KEY (kind, key)
);
CREATE INDEX IF NOT EXISTS idx_effect_due ON effect(kind, due, seq);
CREATE TABLE IF NOT EXISTS delivery_row (
  id TEXT PRIMARY KEY,
  ticket_id TEXT NOT NULL,
  producer TEXT NOT NULL,
  status TEXT NOT NULL,
  at INTEGER NOT NULL,
  node_id TEXT NOT NULL DEFAULT 'local'
);
CREATE INDEX IF NOT EXISTS idx_delivery_ticket ON delivery_row(ticket_id, at DESC);
CREATE INDEX IF NOT EXISTS idx_delivery_status ON delivery_row(status);
`;

/** 需要补列的旧表（列名 → 列定义），用于已存在的库向后兼容 */
const COLUMN_ADDITIONS: ReadonlyArray<{ table: string; column: string; definition: string }> = [
  { table: 'reply_receipt', column: 'text', definition: "TEXT NOT NULL DEFAULT ''" },
  { table: 'reply_receipt', column: 'seq', definition: 'INTEGER NOT NULL DEFAULT 0' },
  { table: 'reply_receipt', column: 'discarded', definition: 'TEXT' },
  { table: 'ticket', column: 'follows_json', definition: 'TEXT' },
  { table: 'ticket', column: 'answered_json', definition: 'TEXT' },
];

/**
 * 就地补列（已存在的库新增字段时使用）。
 * @param db 已打开的数据库
 */
export function migrateColumns(db: {
  prepare(sql: string): { all(): unknown[] };
  exec(sql: string): void;
}): void {
  for (const item of COLUMN_ADDITIONS) {
    const rows = db.prepare(`PRAGMA table_info(${item.table})`).all() as Array<{ name?: string }>;
    if (rows.length === 0 || rows.some((row) => row.name === item.column)) {
      continue;
    }
    db.exec(`ALTER TABLE ${item.table} ADD COLUMN ${item.column} ${item.definition}`);
  }
}

/** 数据库行 → Trigger 记录 */
export interface TriggerRowShape {
  id: string;
  source: string;
  source_id: string;
  actor: string;
  human: number;
  object_id: string;
  thread_key: string;
  preview: string;
  at: string;
  payload: string;
  disposition: string;
  filter_code: string | null;
  node_id: string;
}

/** 数据库行 → 订阅记录 */
export interface SubscriptionRowShape {
  thread_key: string;
  ticket_id: string;
  own: number;
  context: number;
  at: number;
  node_id: string;
}

/** 数据库行 → 交回记录 */
export interface HandbackRowShape {
  ticket_id: string;
  trigger_id: string;
  reason: string;
  at: number;
  node_id: string;
}

/**
 * 把数据库行映射为 Trigger 记录。
 * @param row 行数据
 * @returns Trigger 记录
 */
export function toTrigger(row: TriggerRowShape): TriggerRecord {
  return {
    id: row.id,
    source: row.source,
    sourceId: row.source_id,
    actor: row.actor,
    human: row.human === 1,
    objectId: row.object_id,
    threadKey: row.thread_key,
    preview: row.preview,
    at: row.at,
    payload: row.payload,
    disposition: row.disposition as TriggerDisposition,
    filterCode: row.filter_code ?? undefined,
    nodeId: row.node_id,
  };
}

/**
 * 把数据库行映射为订阅记录。
 * @param row 行数据
 * @returns 订阅记录
 */
export function toSubscription(row: SubscriptionRowShape): SubscriptionRecord {
  return {
    threadKey: row.thread_key,
    ticketId: row.ticket_id,
    own: row.own === 1,
    context: row.context === 1,
    at: row.at,
    nodeId: row.node_id,
  };
}

/**
 * 把数据库行映射为交回记录。
 * @param row 行数据
 * @returns 交回记录
 */
export function toHandback(row: HandbackRowShape): HandbackRow {
  return {
    ticketId: row.ticket_id,
    triggerId: row.trigger_id,
    reason: row.reason,
    at: row.at,
    nodeId: row.node_id,
  };
}
