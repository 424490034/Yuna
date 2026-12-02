// info Super-agent 领域层存储：工单 / 决定 / 评估 / Thread 评估态 / 健康 / 回执 / KV
// info 与 storeCore 拆开，保持单文件职责与行数上限

import type { DatabaseSync } from 'node:sqlite';
import type { Decision, Evaluation, ThreadEvalState } from './evalCore';
import type { Ticket } from './ticketCore';
import type { DeliveryRecord } from './deliveryCore';

/** 健康项记录 */
export interface HealthRecord {
  /** 项名 */
  name: string;
  /** 状态 */
  state: 'ready' | 'error' | 'starting';
  /** 详情 */
  detail?: string;
  /** 时刻（毫秒） */
  at: number;
}

/** 回执记录（外发消息的投递状态） */
export interface ReplyReceipt {
  /** 回执 id（幂等键） */
  id: string;
  /** 工单 id */
  ticketId?: string;
  /** 会话标识 */
  conversation: string;
  /** 用途 */
  purpose: string;
  /** 消息正文 */
  text: string;
  /** 队列序号（同工单同会话按此严格有序） */
  seq: number;
  /** 状态（withdrawn 表示被撤回，永不再发） */
  status: 'waiting' | 'sent' | 'failed' | 'withdrawn';
  /** 尝试次数 */
  attempts: number;
  /** 最近错误 */
  error?: string;
  /** 被丢弃的原因（channelGone / channelIgnored；有值即永不重排） */
  discarded?: string;
  /** 时刻（毫秒） */
  at: number;
}

/** 领域层存储句柄 */
export interface SuperAgentDomainStore {
  /** 写入（或覆盖）工单 */
  upsertTicket(ticket: Ticket): void;
  /** 读取工单（不存在返回 undefined） */
  getTicket(id: string): Ticket | undefined;
  /** 列出全部工单（最新优先） */
  listTickets(): Ticket[];
  /** 列出开启中的工单（最新优先） */
  listOpenTickets(): Ticket[];
  /** 设置工单绑定的执行器会话 id */
  setTicketSession(ticketId: string, sessionId: string | null): void;
  /** 读取工单绑定的执行器会话 id */
  getTicketSession(ticketId: string): string | undefined;
  /** 按执行器会话 id 反查所属工单 id（未绑定返回 undefined） */
  ticketIdBySession(sessionId: string): string | undefined;

  /** 写入决定 */
  insertDecision(decision: Decision): void;
  /** 按 Thread 列出决定（最新优先） */
  listDecisionsByThread(threadKey: string): Decision[];
  /** 按类型列出决定（最新优先，带条数上限） */
  listDecisionsByKinds(kinds: readonly string[], limit: number): Decision[];
  /** 标记某决定已被人忽略 */
  dismissDecision(id: string): boolean;

  /** 写入（或覆盖）评估 */
  upsertEval(evaluation: Evaluation): void;
  /** 删除评估 */
  deleteEval(id: string): void;
  /** 读取某 Thread 的活跃评估 */
  getEvalByThread(threadKey: string): Evaluation | undefined;
  /** 列出全部活跃评估 */
  listEvals(): Evaluation[];

  /** 写入（或覆盖）Thread 评估态 */
  upsertThreadEvalState(state: ThreadEvalState): void;
  /** 读取 Thread 评估态 */
  getThreadEvalState(threadKey: string): ThreadEvalState | undefined;

  /** 写入健康项 */
  setHealth(record: HealthRecord): void;
  /** 读取全部健康项 */
  listHealth(): HealthRecord[];

  /** 写入回执 */
  upsertReceipt(receipt: ReplyReceipt): void;
  /** 读取单条回执 */
  getReceipt(id: string): ReplyReceipt | undefined;
  /** 列出某工单某会话上更早的等待中回执（有序发送用） */
  earlierWaiting(ticketId: string, conversation: string, seq: number): ReplyReceipt | undefined;
  /** 列出等待中的回执（按 seq 升序） */
  listWaitingReceipts(limit?: number): ReplyReceipt[];
  /** 读当前最大队列序号（重启后据此续号，避免新旧回执序号冲突） */
  maxReceiptSeq(): number;
  /** 列出连续失败的外发回执 */
  listFailingReceipts(limit?: number): ReplyReceipt[];

  /** 写入（或覆盖）一条投递记录 */
  upsertDelivery(record: DeliveryRecord): void;
  /** 读取单条投递记录 */
  getDelivery(id: string): DeliveryRecord | undefined;
  /** 列出全部投递记录（重启后重建幂等集合） */
  listDeliveries(): DeliveryRecord[];
  /** 按状态列出投递记录 */
  listDeliveriesByStatus(status: DeliveryRecord['status']): DeliveryRecord[];
  /** 删除一条投递记录（投递失败撤销记账） */
  deleteDelivery(id: string): void;

  /** 读 KV */
  getValue(key: string): string | undefined;
  /** 写 KV */
  setValue(key: string, value: string): void;
}

/** 工单行形状 */
interface TicketRowShape {
  id: string;
  title: string;
  decision_id: string;
  origin_json: string;
  mandate_json: string;
  inputs_json: string;
  assignments_json: string;
  undelivered_json: string;
  delivery_json: string | null;
  attention_json: string | null;
  follows_json: string | null;
  answered_json: string | null;
  ended_json: string | null;
  created_at: string;
  updated_at: number;
}

/** 决定行形状 */
interface DecisionRowShape {
  id: string;
  thread_key: string;
  eval_id: string;
  trigger_ids_json: string;
  kind: string;
  reason_json: string;
  strength: string;
  policy_version: string;
  ticket_id: string | null;
  audit_json: string | null;
  dismissed: number;
  at: string;
}

/** 回执行形状 */
interface ReceiptRowShape {
  id: string;
  ticket_id: string | null;
  conversation: string;
  purpose: string;
  text: string;
  seq: number;
  status: string;
  attempts: number;
  error: string | null;
  discarded: string | null;
  at: number;
}

/** 评估行形状 */
interface EvalRowShape {
  id: string;
  thread_key: string;
  trigger_ids_json: string;
  primary_trigger_id: string | null;
  strength: string;
  actor_json: string;
  basis_json: string;
  policy_version: string;
  started_at: string;
  deadline: string;
  delivered_at: string | null;
  expired_count: number;
}

/** 投递记录行形状 */
interface DeliveryRowShape {
  id: string;
  ticket_id: string;
  producer: string;
  status: string;
  at: number;
}

/** 解析 JSON 字段（损坏时返回 undefined） */
function parseJson<T>(raw: string | null): T | undefined {
  if (!raw) {
    return undefined;
  }
  try {
    return JSON.parse(raw) as T;
  } catch {
    return undefined;
  }
}

/**
 * 行 → 工单。
 * @param row 行数据
 * @returns 工单
 */
function toTicket(row: TicketRowShape): Ticket {
  const delivery = parseJson<Ticket['delivery']>(row.delivery_json);
  const attention = parseJson<Ticket['attention']>(row.attention_json);
  const follows = parseJson<Ticket['follows']>(row.follows_json);
  const answered = parseJson<string[]>(row.answered_json);
  const ended = parseJson<Ticket['ended']>(row.ended_json);
  return {
    id: row.id,
    title: row.title,
    decisionId: row.decision_id,
    mandate: parseJson<Ticket['mandate']>(row.mandate_json) as Ticket['mandate'],
    assignments: parseJson<Ticket['assignments']>(row.assignments_json) ?? [],
    inputs: parseJson<Ticket['inputs']>(row.inputs_json) ?? [],
    undelivered: parseJson<string[]>(row.undelivered_json) ?? [],
    origin: parseJson<Ticket['origin']>(row.origin_json) as Ticket['origin'],
    createdAt: row.created_at,
    updatedAt: new Date(row.updated_at).toISOString(),
    ...(delivery ? { delivery } : {}),
    ...(attention ? { attention } : {}),
    ...(follows?.length ? { follows } : {}),
    ...(answered?.length ? { answered } : {}),
    ...(ended ? { ended } : {}),
  };
}

/**
 * 行 → 决定。
 * @param row 行数据
 * @returns 决定
 */
function toDecision(row: DecisionRowShape): Decision {
  return {
    id: row.id,
    evalId: row.eval_id,
    threadKey: row.thread_key,
    triggerIds: parseJson<string[]>(row.trigger_ids_json) ?? [],
    policyVersion: row.policy_version,
    at: row.at,
    kind: row.kind as Decision['kind'],
    reason: parseJson<Decision['reason']>(row.reason_json) ?? [],
    strength: row.strength as Decision['strength'],
    ...(row.ticket_id ? { ticketId: row.ticket_id } : {}),
    ...(parseJson<Record<string, unknown>>(row.audit_json)
      ? { audit: parseJson<Record<string, unknown>>(row.audit_json) }
      : {}),
    ...(row.dismissed === 1 ? { dismissed: true as const } : {}),
  };
}

/**
 * 行 → 回执。
 * @param row 行数据
 * @returns 回执
 */
function toReceipt(row: ReceiptRowShape): ReplyReceipt {
  return {
    id: row.id,
    ...(row.ticket_id ? { ticketId: row.ticket_id } : {}),
    conversation: row.conversation,
    purpose: row.purpose,
    text: row.text,
    seq: row.seq,
    status: row.status as ReplyReceipt['status'],
    attempts: row.attempts,
    ...(row.error ? { error: row.error } : {}),
    ...(row.discarded ? { discarded: row.discarded } : {}),
    at: row.at,
  };
}

/**
 * 行 → 评估。
 * @param row 行数据
 * @returns 评估
 */
function toEval(row: EvalRowShape): Evaluation {
  return {
    id: row.id,
    threadKey: row.thread_key,
    triggerIds: parseJson<string[]>(row.trigger_ids_json) ?? [],
    ...(row.primary_trigger_id ? { primaryTriggerId: row.primary_trigger_id } : {}),
    strength: row.strength as Evaluation['strength'],
    actor: parseJson<Evaluation['actor']>(row.actor_json) as Evaluation['actor'],
    basis: parseJson<Evaluation['basis']>(row.basis_json) as Evaluation['basis'],
    policyVersion: row.policy_version,
    startedAt: row.started_at,
    deadline: row.deadline,
    ...(row.delivered_at ? { deliveredAt: row.delivered_at } : {}),
  };
}

/**
 * 行 → 投递记录。
 * @param row 行数据
 * @returns 投递记录
 */
function toDelivery(row: DeliveryRowShape): DeliveryRecord {
  return {
    id: row.id,
    ticketId: row.ticket_id,
    producer: row.producer as DeliveryRecord['producer'],
    status: row.status as DeliveryRecord['status'],
    at: row.at,
  };
}

/**
 * 创建领域层存储（复用同一个数据库连接）。
 * @param db 已打开的数据库
 * @returns 领域层句柄
 */
export function createDomainStore(db: DatabaseSync): SuperAgentDomainStore {
  const stmts = {
    upsertTicket: db.prepare(
      `INSERT INTO ticket
       (id, title, decision_id, origin_json, mandate_json, execution_json, inputs_json, assignments_json,
        undelivered_json, delivery_json, attention_json, follows_json, answered_json, ended_json, created_at, updated_at, node_id)
       VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'local')
       ON CONFLICT(id) DO UPDATE SET
         title = excluded.title,
         origin_json = excluded.origin_json,
         mandate_json = excluded.mandate_json,
         inputs_json = excluded.inputs_json,
         assignments_json = excluded.assignments_json,
         undelivered_json = excluded.undelivered_json,
         delivery_json = excluded.delivery_json,
         attention_json = excluded.attention_json,
         follows_json = excluded.follows_json,
         answered_json = excluded.answered_json,
         ended_json = excluded.ended_json,
         updated_at = excluded.updated_at`,
    ),
    getTicket: db.prepare('SELECT * FROM ticket WHERE id = ?'),
    listTickets: db.prepare('SELECT * FROM ticket ORDER BY updated_at DESC'),
    listOpenTickets: db.prepare('SELECT * FROM ticket WHERE ended_json IS NULL ORDER BY updated_at DESC'),
    setSession: db.prepare(
      `INSERT INTO ticket_session (ticket_id, worker_session_id) VALUES (?, ?)
       ON CONFLICT(ticket_id) DO UPDATE SET worker_session_id = excluded.worker_session_id`,
    ),
    getSession: db.prepare('SELECT worker_session_id AS sid FROM ticket_session WHERE ticket_id = ?'),
    getTicketBySession: db.prepare(
      'SELECT ticket_id FROM ticket_session WHERE worker_session_id = ? ORDER BY ticket_id LIMIT 1',
    ),

    insertDecision: db.prepare(
      `INSERT INTO decision
       (id, thread_key, eval_id, trigger_ids_json, kind, reason_json, strength, policy_version,
        ticket_id, mandate_json, audit_json, dismissed, at, node_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, 'local')
       ON CONFLICT(id) DO NOTHING`,
    ),
    decisionsByThread: db.prepare('SELECT * FROM decision WHERE thread_key = ? ORDER BY at DESC'),
    decisionsByKinds: db.prepare(
      'SELECT * FROM decision WHERE kind IN (SELECT value FROM json_each(?)) ORDER BY at DESC LIMIT ?',
    ),
    dismissDecision: db.prepare('UPDATE decision SET dismissed = 1 WHERE id = ?'),

    upsertEval: db.prepare(
      `INSERT INTO eval_row
       (id, thread_key, trigger_ids_json, primary_trigger_id, strength, actor_json, basis_json,
        policy_version, started_at, deadline, delivered_at, expired_count, node_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'local')
       ON CONFLICT(id) DO UPDATE SET
         trigger_ids_json = excluded.trigger_ids_json,
         primary_trigger_id = excluded.primary_trigger_id,
         deadline = excluded.deadline,
         delivered_at = excluded.delivered_at`,
    ),
    deleteEval: db.prepare('DELETE FROM eval_row WHERE id = ?'),
    evalByThread: db.prepare('SELECT * FROM eval_row WHERE thread_key = ?'),
    listEvals: db.prepare('SELECT * FROM eval_row'),

    upsertThreadState: db.prepare(
      `INSERT INTO thread_eval_state (thread_key, pending_json, expired, last_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(thread_key) DO UPDATE SET
         pending_json = excluded.pending_json,
         expired = excluded.expired,
         last_at = excluded.last_at`,
    ),
    getThreadState: db.prepare('SELECT * FROM thread_eval_state WHERE thread_key = ?'),

    setHealth: db.prepare(
      `INSERT INTO service_health (name, state, detail, at) VALUES (?, ?, ?, ?)
       ON CONFLICT(name) DO UPDATE SET state = excluded.state, detail = excluded.detail, at = excluded.at`,
    ),
    listHealth: db.prepare('SELECT * FROM service_health ORDER BY name ASC'),

    upsertReceipt: db.prepare(
      `INSERT INTO reply_receipt (id, ticket_id, conversation, purpose, text, seq, status, attempts, error, discarded, at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET status = excluded.status, attempts = excluded.attempts,
         error = excluded.error, discarded = excluded.discarded, at = excluded.at`,
    ),
    getReceipt: db.prepare('SELECT * FROM reply_receipt WHERE id = ?'),
    earlierWaiting: db.prepare(
      `SELECT * FROM reply_receipt
       WHERE status = 'waiting' AND discarded IS NULL AND ticket_id = ? AND conversation = ? AND seq < ?
       ORDER BY seq ASC LIMIT 1`,
    ),
    waitingReceipts: db.prepare(
      "SELECT * FROM reply_receipt WHERE status = 'waiting' AND discarded IS NULL ORDER BY seq ASC LIMIT ?",
    ),
    maxReceiptSeq: db.prepare('SELECT COALESCE(MAX(seq), 0) AS maxSeq FROM reply_receipt'),
    failingReceipts: db.prepare(
      "SELECT * FROM reply_receipt WHERE status = 'failed' AND discarded IS NULL ORDER BY at DESC LIMIT ?",
    ),

    upsertDelivery: db.prepare(
      `INSERT INTO delivery_row (id, ticket_id, producer, status, at, node_id)
       VALUES (?, ?, ?, ?, ?, 'local')
       ON CONFLICT(id) DO UPDATE SET status = excluded.status, at = excluded.at`,
    ),
    getDelivery: db.prepare('SELECT * FROM delivery_row WHERE id = ?'),
    listDeliveries: db.prepare('SELECT * FROM delivery_row ORDER BY at ASC'),
    deliveriesByStatus: db.prepare('SELECT * FROM delivery_row WHERE status = ? ORDER BY at ASC'),
    deleteDelivery: db.prepare('DELETE FROM delivery_row WHERE id = ?'),

    getValue: db.prepare('SELECT value FROM kv WHERE key = ?'),
    setValue: db.prepare(
      'INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    ),
  };

  return {
    upsertTicket(ticket: Ticket): void {
      stmts.upsertTicket.run(
        ticket.id,
        ticket.title,
        ticket.decisionId,
        JSON.stringify(ticket.origin),
        JSON.stringify(ticket.mandate),
        JSON.stringify(ticket.inputs),
        JSON.stringify(ticket.assignments),
        JSON.stringify(ticket.undelivered),
        ticket.delivery ? JSON.stringify(ticket.delivery) : null,
        ticket.attention ? JSON.stringify(ticket.attention) : null,
        ticket.follows?.length ? JSON.stringify(ticket.follows) : null,
        ticket.answered?.length ? JSON.stringify(ticket.answered) : null,
        ticket.ended ? JSON.stringify(ticket.ended) : null,
        ticket.createdAt,
        Date.parse(ticket.updatedAt) || Date.now(),
      );
    },

    getTicket(id: string): Ticket | undefined {
      const row = stmts.getTicket.get(id) as TicketRowShape | undefined;
      return row ? toTicket(row) : undefined;
    },

    listTickets(): Ticket[] {
      const rows = stmts.listTickets.all() as unknown as TicketRowShape[];
      return rows.map(toTicket);
    },

    listOpenTickets(): Ticket[] {
      const rows = stmts.listOpenTickets.all() as unknown as TicketRowShape[];
      return rows.map(toTicket);
    },

    setTicketSession(ticketId: string, sessionId: string | null): void {
      stmts.setSession.run(sessionId, ticketId);
    },

    getTicketSession(ticketId: string): string | undefined {
      const row = stmts.getSession.get(ticketId) as { sid?: string | null } | undefined;
      return row?.sid ?? undefined;
    },

    ticketIdBySession(sessionId: string): string | undefined {
      const row = stmts.getTicketBySession.get(sessionId) as { ticket_id?: string } | undefined;
      return row?.ticket_id ?? undefined;
    },

    insertDecision(decision: Decision): void {
      stmts.insertDecision.run(
        decision.id,
        decision.threadKey,
        decision.evalId,
        JSON.stringify(decision.triggerIds),
        decision.kind,
        JSON.stringify(decision.reason),
        decision.strength,
        decision.policyVersion,
        decision.ticketId ?? null,
        decision.audit ? JSON.stringify(decision.audit) : null,
        decision.dismissed ? 1 : 0,
        decision.at,
      );
    },

    listDecisionsByThread(threadKey: string): Decision[] {
      const rows = stmts.decisionsByThread.all(threadKey) as unknown as DecisionRowShape[];
      return rows.map(toDecision);
    },

    listDecisionsByKinds(kinds: readonly string[], limit: number): Decision[] {
      const rows = stmts.decisionsByKinds.all(JSON.stringify(kinds), limit) as unknown as DecisionRowShape[];
      return rows.map(toDecision);
    },

    dismissDecision(id: string): boolean {
      const result = stmts.dismissDecision.run(id);
      return Number(result.changes) > 0;
    },

    upsertEval(evaluation: Evaluation): void {
      stmts.upsertEval.run(
        evaluation.id,
        evaluation.threadKey,
        JSON.stringify(evaluation.triggerIds),
        evaluation.primaryTriggerId ?? null,
        evaluation.strength,
        JSON.stringify(evaluation.actor),
        JSON.stringify(evaluation.basis),
        evaluation.policyVersion,
        evaluation.startedAt,
        evaluation.deadline,
        evaluation.deliveredAt ?? null,
      );
    },

    deleteEval(id: string): void {
      stmts.deleteEval.run(id);
    },

    getEvalByThread(threadKey: string): Evaluation | undefined {
      const row = stmts.evalByThread.get(threadKey) as EvalRowShape | undefined;
      return row ? toEval(row) : undefined;
    },

    listEvals(): Evaluation[] {
      const rows = stmts.listEvals.all() as unknown as EvalRowShape[];
      return rows.map(toEval);
    },

    upsertThreadEvalState(state: ThreadEvalState): void {
      stmts.upsertThreadState.run(
        state.threadKey,
        JSON.stringify(state.pending),
        state.expired,
        state.lastAt ?? null,
      );
    },

    getThreadEvalState(threadKey: string): ThreadEvalState | undefined {
      const row = stmts.getThreadState.get(threadKey) as
        | { thread_key: string; pending_json: string; expired: number; last_at: string | null }
        | undefined;
      if (!row) {
        return undefined;
      }
      return {
        threadKey: row.thread_key,
        pending: parseJson<string[]>(row.pending_json) ?? [],
        expired: row.expired,
        ...(row.last_at ? { lastAt: row.last_at } : {}),
      };
    },

    setHealth(record: HealthRecord): void {
      stmts.setHealth.run(record.name, record.state, record.detail ?? null, record.at);
    },

    listHealth(): HealthRecord[] {
      const rows = stmts.listHealth.all() as unknown as Array<{
        name: string;
        state: string;
        detail: string | null;
        at: number;
      }>;
      return rows.map((row) => ({
        name: row.name,
        state: row.state as HealthRecord['state'],
        ...(row.detail ? { detail: row.detail } : {}),
        at: row.at,
      }));
    },

    upsertReceipt(receipt: ReplyReceipt): void {
      stmts.upsertReceipt.run(
        receipt.id,
        receipt.ticketId ?? null,
        receipt.conversation,
        receipt.purpose,
        receipt.text,
        receipt.seq,
        receipt.status,
        receipt.attempts,
        receipt.error ?? null,
        receipt.discarded ?? null,
        receipt.at,
      );
    },

    getReceipt(id: string): ReplyReceipt | undefined {
      const row = stmts.getReceipt.get(id) as ReceiptRowShape | undefined;
      return row ? toReceipt(row) : undefined;
    },

    earlierWaiting(ticketId: string, conversation: string, seq: number): ReplyReceipt | undefined {
      const row = stmts.earlierWaiting.get(ticketId, conversation, seq) as ReceiptRowShape | undefined;
      return row ? toReceipt(row) : undefined;
    },

    listWaitingReceipts(limit?: number): ReplyReceipt[] {
      const rows = stmts.waitingReceipts.all(limit ?? 50) as unknown as ReceiptRowShape[];
      return rows.map(toReceipt);
    },

    maxReceiptSeq(): number {
      const row = stmts.maxReceiptSeq.get() as { maxSeq?: number } | undefined;
      const value = Number(row?.maxSeq ?? 0);
      return Number.isFinite(value) && value > 0 ? value : 0;
    },

    listFailingReceipts(limit?: number): ReplyReceipt[] {
      const rows = stmts.failingReceipts.all(limit ?? 20) as unknown as ReceiptRowShape[];
      return rows.map(toReceipt);
    },

    upsertDelivery(record: DeliveryRecord): void {
      stmts.upsertDelivery.run(record.id, record.ticketId, record.producer, record.status, record.at);
    },

    getDelivery(id: string): DeliveryRecord | undefined {
      const row = stmts.getDelivery.get(id) as DeliveryRowShape | undefined;
      return row ? toDelivery(row) : undefined;
    },

    listDeliveries(): DeliveryRecord[] {
      const rows = stmts.listDeliveries.all() as unknown as DeliveryRowShape[];
      return rows.map(toDelivery);
    },

    listDeliveriesByStatus(status: DeliveryRecord['status']): DeliveryRecord[] {
      const rows = stmts.deliveriesByStatus.all(status) as unknown as DeliveryRowShape[];
      return rows.map(toDelivery);
    },

    deleteDelivery(id: string): void {
      stmts.deleteDelivery.run(id);
    },

    getValue(key: string): string | undefined {
      const row = stmts.getValue.get(key) as { value?: string } | undefined;
      return row?.value;
    },

    setValue(key: string, value: string): void {
      stmts.setValue.run(key, value);
    },
  };
}
