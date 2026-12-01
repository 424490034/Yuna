// info Super-agent 基础存储：node:sqlite + WAL + 状态目录独占锁
// info Trigger/Thread 为权威表，预留 node_id 列供多主机分区扩展（首期恒 local）

import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { acquireStateDirLock } from './storeLock';
import { createStatements } from './storeStatements';
import { createDomainStore, type SuperAgentDomainStore } from './domainStore';
import { openSchema, type SchemaOutcome } from './migrationCore';
import {
  toHandback,
  toSubscription,
  toTrigger,
  type HandbackRowShape,
  type SubscriptionRowShape,
  type TriggerRowShape,
} from './storeSchema';

/** Trigger 处置去向 */
export type TriggerDisposition = 'pending' | 'fanned-out' | 'filtered' | 'evaluating';

/** Trigger 记录（落库形态） */
export interface TriggerRecord {
  /** 全局唯一 id（由 idsCore 派生） */
  id: string;
  /** 来源类别 */
  source: string;
  /** 来源实例标识 */
  sourceId: string;
  /** 触发者 */
  actor: string;
  /** 是否由人发送 */
  human: boolean;
  /** 所属对象 id */
  objectId: string;
  /** 所属 Thread 键 */
  threadKey: string;
  /** 内容预览 */
  preview: string;
  /** 事件时刻 */
  at: string;
  /** 原始载荷（JSON 字符串） */
  payload: string;
  /** 处置去向 */
  disposition: TriggerDisposition;
  /** 被过滤原因码（disposition=filtered 时有值） */
  filterCode?: string;
  /** 节点分区键（首期恒 local） */
  nodeId: string;
}

/** 插入结果：新写入 / 已存在 */
export type InsertOutcome = 'stored' | 'duplicate';

/** 订阅关系记录（Ticket ↔ Thread 多对多） */
export interface SubscriptionRecord {
  /** Thread 键 */
  threadKey: string;
  /** 工单 id */
  ticketId: string;
  /** 是否为工单自有的 Thread（自有可恢复、可决策跟进） */
  own: boolean;
  /** 是否为仅上下文订阅（不授予跟进所有权，不恢复已结束工单） */
  context: boolean;
  /** 建立时刻（毫秒时间戳） */
  at: number;
  /** 节点分区键（首期恒 local） */
  nodeId: string;
}

/** 交回记录（每工单每 Trigger 只允许一次，重启后仍须成立） */
export interface HandbackRow {
  /** 工单 id */
  ticketId: string;
  /** Trigger id */
  triggerId: string;
  /** 交回理由码 */
  reason: string;
  /** 交回时刻（毫秒时间戳） */
  at: number;
  /** 节点分区键（首期恒 local） */
  nodeId: string;
}

/** Super-agent 存储句柄 */
export interface SuperAgentStore {
  /** 底层数据库连接（供队列等独立存储复用同一连接与事务） */
  readonly db: DatabaseSync;
  /** 读 PRAGMA journal_mode（小写） */
  journalMode(): string;
  /** 列出某表列名 */
  listColumns(table: string): string[];
  /** 插入 Trigger（幂等：同 id 返回 duplicate，不覆盖） */
  insertTrigger(record: TriggerRecord): InsertOutcome;
  /** 按 id 读 Trigger */
  getTrigger(id: string): TriggerRecord | undefined;
  /** 按 Thread 列出 Trigger（最新优先） */
  listTriggersByThread(threadKey: string): TriggerRecord[];
  /** 列出全部 Trigger（评估驱动拾取用，最旧优先） */
  listAllTriggers(): TriggerRecord[];
  /** 更新 Trigger 处置去向（评估驱动用：pending → evaluating/filtered） */
  markDisposition(id: string, disposition: TriggerDisposition, filterCode?: string): void;
  /** 写入（或覆盖）一条订阅关系 */
  upsertSubscription(record: SubscriptionRecord): void;
  /** 删除某工单在某 Thread 上的订阅 */
  deleteSubscription(threadKey: string, ticketId: string): boolean;
  /** 按 Thread 列出订阅（扇出用） */
  listSubscriptionsByThread(threadKey: string): SubscriptionRecord[];
  /** 按工单列出订阅（详情页展示用） */
  listSubscriptionsByTicket(ticketId: string): SubscriptionRecord[];
  /** 列出全部订阅（重启重建内存索引用） */
  listAllSubscriptions(): SubscriptionRecord[];
  /** 记录一次交回（已存在返回 false，保证每工单每 Trigger 只交回一次） */
  insertHandback(row: HandbackRow): boolean;
  /** 查询某工单是否已对某 Trigger 交回过 */
  hasHandback(ticketId: string, triggerId: string): boolean;
  /** 列出某 Trigger 的全部交回记录 */
  listHandbacksByTrigger(triggerId: string): HandbackRow[];
  /** 统计某时刻之后的 Trigger 计数（收到 / 被过滤 / 丢弃） */
  countTriggersSince(since: string): { received: number; filtered: number; dropped: number };
  /** 本次打开时发生的 schema 版本变化 */
  readonly schema: SchemaOutcome;
  /** 领域层读写（工单 / 决定 / 评估 / 健康 / 回执 / KV） */
  readonly domain: SuperAgentDomainStore;
  /** 关闭数据库并释放目录锁 */
  close(): void;
}

/** 数据库文件名 */
const DB_FILE = 'orchestrator.sqlite';

/** 打开存储的选项 */
export interface OpenStoreOptions {
  /** 本进程持有期间状态目录锁丢失时的回调（锁被其他实例接管） */
  onLockCompromised?: (error: Error) => void;
}

/**
 * 打开（或创建）Super-agent 存储。
 * @param stateDir 状态目录（不存在时自动创建）
 * @param options 选项
 * @returns 存储句柄
 */
export function openSuperAgentStore(
  stateDir: string,
  options: OpenStoreOptions = {},
): SuperAgentStore {
  mkdirSync(stateDir, { recursive: true, mode: 0o700 });
  const releaseLock = acquireStateDirLock(stateDir, {
    ...(options.onLockCompromised ? { onCompromised: options.onLockCompromised } : {}),
  });
  const db = new DatabaseSync(join(stateDir, DB_FILE));
  let schema: SchemaOutcome;
  try {
    // info 建表与版本迁移合为一步：老库先在单事务里迁到当前版本，再交给各组件使用
    schema = openSchema(db);
  } catch (err) {
    db.close();
    releaseLock();
    throw err;
  }

  /** 预编译语句（打开时一次性创建，运行期复用） */
  const stmts = createStatements(db);
  /** 领域层句柄（与基础表共用同一连接） */
  const domain = createDomainStore(db);

  let closed = false;

  return {
    db,

    journalMode(): string {
      const row = db.prepare('PRAGMA journal_mode').get() as { journal_mode?: string } | undefined;
      return String(row?.journal_mode ?? '').toLowerCase();
    },

    listColumns(table: string): string[] {
      const rows = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
      return rows.map((r) => r.name);
    },

    insertTrigger(record: TriggerRecord): InsertOutcome {
      const result = stmts.insert.run(
        record.id,
        record.source,
        record.sourceId,
        record.actor,
        record.human ? 1 : 0,
        record.objectId,
        record.threadKey,
        record.preview,
        record.at,
        record.payload,
        record.disposition,
        record.filterCode ?? null,
        record.nodeId,
      );
      // info changes===0 表示命中 ON CONFLICT，即重复
      return Number(result.changes) > 0 ? 'stored' : 'duplicate';
    },

    getTrigger(id: string): TriggerRecord | undefined {
      const row = stmts.get.get(id) as TriggerRowShape | undefined;
      return row ? toTrigger(row) : undefined;
    },

    listTriggersByThread(threadKey: string): TriggerRecord[] {
      const rows = stmts.byThread.all(threadKey) as unknown as TriggerRowShape[];
      return rows.map(toTrigger);
    },

    listAllTriggers(): TriggerRecord[] {
      const rows = stmts.all.all() as unknown as TriggerRowShape[];
      return rows.map(toTrigger);
    },

    markDisposition(id: string, disposition: TriggerDisposition, filterCode?: string): void {
      stmts.markDisposition.run(disposition, filterCode ?? null, id);
    },

    upsertSubscription(record: SubscriptionRecord): void {
      stmts.upsertSub.run(
        record.threadKey,
        record.ticketId,
        record.own ? 1 : 0,
        record.context ? 1 : 0,
        record.at,
        record.nodeId,
      );
    },

    deleteSubscription(threadKey: string, ticketId: string): boolean {
      const result = stmts.deleteSub.run(threadKey, ticketId);
      return Number(result.changes) > 0;
    },

    listSubscriptionsByThread(threadKey: string): SubscriptionRecord[] {
      const rows = stmts.subsByThread.all(threadKey) as unknown as SubscriptionRowShape[];
      return rows.map(toSubscription);
    },

    listSubscriptionsByTicket(ticketId: string): SubscriptionRecord[] {
      const rows = stmts.subsByTicket.all(ticketId) as unknown as SubscriptionRowShape[];
      return rows.map(toSubscription);
    },

    listAllSubscriptions(): SubscriptionRecord[] {
      const rows = stmts.subsAll.all() as unknown as SubscriptionRowShape[];
      return rows.map(toSubscription);
    },

    insertHandback(row: HandbackRow): boolean {
      const result = stmts.insertHandback.run(
        row.ticketId,
        row.triggerId,
        row.reason,
        row.at,
        row.nodeId,
      );
      // info changes===0 表示该工单已交回过同一 Trigger
      return Number(result.changes) > 0;
    },

    hasHandback(ticketId: string, triggerId: string): boolean {
      return Boolean(stmts.hasHandback.get(ticketId, triggerId));
    },

    listHandbacksByTrigger(triggerId: string): HandbackRow[] {
      const rows = stmts.handbacksByTrigger.all(triggerId) as unknown as HandbackRowShape[];
      return rows.map(toHandback);
    },

    schema,

    countTriggersSince(since: string): { received: number; filtered: number; dropped: number } {
      const rows = stmts.countByDispositionSince.all(since) as unknown as Array<{
        disposition: string;
        total: number;
      }>;
      let received = 0;
      let filtered = 0;
      let dropped = 0;
      for (const row of rows) {
        const total = Number(row.total) || 0;
        received += total;
        if (row.disposition === 'filtered') {
          filtered += total;
        } else if (row.disposition === 'dropped') {
          dropped += total;
        }
      }
      return { received, filtered, dropped };
    },

    domain,

    close(): void {
      if (closed) {
        return;
      }
      closed = true;
      db.close();
      releaseLock();
    },
  };
}
