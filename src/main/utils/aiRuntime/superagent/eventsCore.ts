// info 无头事件外发：领域事件先落库再分发给订阅者，窗口是否打开都不影响投递
// info 与窗口推送分离：窗口只是订阅者之一，没有窗口时事件仍留在库里等待回放

import type { DatabaseSync } from 'node:sqlite';

/** 事件种类 */
export type HeadlessEventKind =
  | 'trigger-received'
  | 'ticket-created'
  | 'ticket-updated'
  | 'ticket-ended'
  | 'decision-recorded'
  | 'source-health'
  | 'runtime-error';

/** 一条领域事件 */
export interface HeadlessEvent {
  /** 单调递增序号（回放游标） */
  seq: number;
  /** 事件种类 */
  kind: HeadlessEventKind;
  /** 事件主题（工单 id / Thread 键 / 健康项名） */
  subject: string;
  /** 结构化载荷 */
  payload: Record<string, unknown>;
  /** 时刻（毫秒） */
  at: number;
}

/** 事件订阅者 */
export type HeadlessEventListener = (event: HeadlessEvent) => void;

/** 事件日志（建表 + 读写） */
export interface HeadlessEventLog {
  /** 追写一条事件，返回落库后的事件（seq 由库分配） */
  append(input: { kind: HeadlessEventKind; subject: string; payload: Record<string, unknown>; at: number }): HeadlessEvent;
  /** 读某个游标之后的事件（按 seq 升序） */
  since(seq: number, limit?: number): HeadlessEvent[];
  /** 读最新序号（未写过事件时为 0） */
  latestSeq(): number;
  /** 只保留最近 N 条（避免日志无限增长） */
  trim(keep: number): number;
}

/** 保留条数上限 */
export const EVENT_LOG_KEEP = 500;

/** 事件行形状 */
interface EventRowShape {
  seq: number;
  kind: string;
  subject: string;
  payload_json: string;
  at: number;
}

/**
 * 行 → 事件。
 * @param row 行数据
 * @returns 事件
 */
function toEvent(row: EventRowShape): HeadlessEvent {
  let payload: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(row.payload_json);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      payload = parsed as Record<string, unknown>;
    }
  } catch {
    // info 载荷损坏时保留空对象，事件本身仍然可用
  }
  return {
    seq: row.seq,
    kind: row.kind as HeadlessEventKind,
    subject: row.subject,
    payload,
    at: row.at,
  };
}

/**
 * 创建事件日志（复用领域库连接）。
 * @param db 已打开的数据库
 * @returns 日志
 */
export function createHeadlessEventLog(db: DatabaseSync): HeadlessEventLog {
  db.exec(`
CREATE TABLE IF NOT EXISTS headless_event (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  subject TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_headless_event_kind ON headless_event(kind, seq);
`);

  const insert = db.prepare(
    'INSERT INTO headless_event (kind, subject, payload_json, at) VALUES (?, ?, ?, ?)',
  );
  const getBySeq = db.prepare('SELECT * FROM headless_event WHERE seq = ?');
  const sinceStmt = db.prepare('SELECT * FROM headless_event WHERE seq > ? ORDER BY seq ASC LIMIT ?');
  const latestStmt = db.prepare('SELECT COALESCE(MAX(seq), 0) AS seq FROM headless_event');
  const trimStmt = db.prepare(
    'DELETE FROM headless_event WHERE seq <= (SELECT COALESCE(MAX(seq), 0) - ? FROM headless_event)',
  );

  return {
    append(input: { kind: HeadlessEventKind; subject: string; payload: Record<string, unknown>; at: number }): HeadlessEvent {
      const result = insert.run(input.kind, input.subject, JSON.stringify(input.payload), input.at);
      const seq = Number(result.lastInsertRowid);
      const row = getBySeq.get(seq) as EventRowShape | undefined;
      return row
        ? toEvent(row)
        : { seq, kind: input.kind, subject: input.subject, payload: input.payload, at: input.at };
    },

    since(seq: number, limit?: number): HeadlessEvent[] {
      const rows = sinceStmt.all(seq, limit ?? 200) as unknown as EventRowShape[];
      return rows.map(toEvent);
    },

    latestSeq(): number {
      const row = latestStmt.get() as { seq?: number } | undefined;
      const value = Number(row?.seq ?? 0);
      return Number.isFinite(value) ? value : 0;
    },

    trim(keep: number): number {
      const result = trimStmt.run(Math.max(0, Math.trunc(keep)));
      return Number(result.changes);
    },
  };
}

/** 无头事件总线 */
export interface HeadlessEventBus {
  /** 发布事件：先落库，再同步分发给当前订阅者 */
  publish(input: { kind: HeadlessEventKind; subject: string; payload?: Record<string, unknown> }): HeadlessEvent;
  /** 订阅事件（返回取消函数） */
  subscribe(listener: HeadlessEventListener): () => void;
  /** 从游标处回放（新打开窗口补齐错过的部分） */
  replay(seq: number, limit?: number): HeadlessEvent[];
  /** 当前游标（最新序号） */
  cursor(): number;
}

/** 事件总线依赖 */
export interface HeadlessEventBusDeps {
  /** 事件日志 */
  log: HeadlessEventLog;
  /** 当前时刻（毫秒） */
  now?: () => number;
  /** 保留条数 */
  keep?: number;
}

/**
 * 创建无头事件总线。
 * @param deps 依赖
 * @returns 总线
 */
export function createHeadlessEventBus(deps: HeadlessEventBusDeps): HeadlessEventBus {
  const now = deps.now ?? (() => Date.now());
  const keep = deps.keep ?? EVENT_LOG_KEEP;
  /** 当前订阅者 */
  const listeners = new Set<HeadlessEventListener>();

  return {
    publish(input: { kind: HeadlessEventKind; subject: string; payload?: Record<string, unknown> }): HeadlessEvent {
      const event = deps.log.append({
        kind: input.kind,
        subject: input.subject,
        payload: input.payload ?? {},
        at: now(),
      });
      // info 单条日志上限：超出后裁掉最老的一批，避免长期运行把库撑大
      if (event.seq % keep === 0) {
        deps.log.trim(keep);
      }
      for (const listener of Array.from(listeners)) {
        try {
          listener(event);
        } catch {
          // info 订阅者异常不影响其它订阅者与后续投递
        }
      }
      return event;
    },

    subscribe(listener: HeadlessEventListener): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    replay(seq: number, limit?: number): HeadlessEvent[] {
      return deps.log.since(seq, limit);
    },

    cursor(): number {
      return deps.log.latestSeq();
    },
  };
}
