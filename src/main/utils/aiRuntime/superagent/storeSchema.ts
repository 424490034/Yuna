// info Super-agent 存储模式：DDL、行类型与行到记录的映射
// info 与 storeCore 分开维护，便于表结构演进时只改动本文件

import type { HandbackRow, SubscriptionRecord, TriggerDisposition, TriggerRecord } from './storeCore';

/** 基础 DDL：WAL + Trigger / Thread / 订阅 / 交回表（含 node_id 预留列） */
export const BASE_DDL = `
PRAGMA journal_mode=WAL;
PRAGMA synchronous=NORMAL;
PRAGMA busy_timeout=5000;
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
`;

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
