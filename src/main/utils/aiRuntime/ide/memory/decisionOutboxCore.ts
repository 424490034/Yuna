/**
 * decisionOutboxCore — 决策记忆 outbox 纯核心
 *
 * 口径：
 * - 队列文件按「决策身份」去重（kind + statement + 否决方案）；
 * - 批量文件原子落盘（临时文件 rename），未提交批次不进入列举；
 * - 失败按文件独立退避，超过上限移入隔离区；过期文件同样隔离；
 * - 状态文件只保存重试元数据，重启后按磁盘事实恢复。
 */

import { createHash } from 'node:crypto';
import path from 'node:path';
import {
  DECISION_DELTA_KINDS,
  DECISION_DELTA_SOURCES,
  parseFriction,
  type DecisionDelta,
  type DecisionDeltaKind,
  type DecisionDeltaSource,
} from './decisionDeltaCore';
import { isDecisionSequence } from './decisionOutboxSequence';

/** 队列锁文件名 */
export const DECISION_OUTBOX_LOCK_NAME = '.outbox.lock';
/** 重试状态文件名 */
export const DECISION_OUTBOX_STATE_NAME = '.outbox-state.json';
/** 隔离区目录名 */
export const DECISION_OUTBOX_QUARANTINE_DIR = '.quarantine';
/** 未提交文件保留时长（7 天） */
export const DECISION_OUTBOX_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** 隔离文件保留时长（30 天） */
export const DECISION_OUTBOX_QUARANTINE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/** 重试退避基数（1s） */
export const DECISION_OUTBOX_BACKOFF_BASE_MS = 1_000;
/** 重试退避上限（5min） */
export const DECISION_OUTBOX_BACKOFF_MAX_MS = 5 * 60 * 1000;
/** 单文件最大重试次数（达到后隔离） */
export const DECISION_OUTBOX_MAX_ATTEMPTS = 5;
/** 队列文件数量上限（超过后拒绝新入队） */
export const DECISION_OUTBOX_MAX_FILES = 1_000;
/** 锁文件过期阈值（30s） */
export const DECISION_OUTBOX_LOCK_STALE_MS = 30_000;
/** 临时文件保留时长（1h） */
export const DECISION_OUTBOX_TEMP_TTL_MS = 60 * 60 * 1000;
/** 批量队列文件名前缀 */
export const DECISION_BATCH_FILE_PREFIX = 'ob-';

/** 单文件重试元数据 */
export interface DecisionOutboxEntryMeta {
  /** 已失败次数 */
  attempts: number;
  /** 下次可重试时间戳 */
  nextAttemptAt: number;
  /** 最近失败原因 */
  lastError?: string;
}

/** 队列重试状态 */
export interface DecisionOutboxState {
  /** 状态版本 */
  version: 1;
  /** 文件键（相对队列根）→ 重试元数据 */
  entries: Record<string, DecisionOutboxEntryMeta>;
}

/** 队列条目（一条决策 + 承载文件） */
export interface DecisionQueueEntry {
  /** 承载文件绝对路径 */
  file: string;
  /** 决策内容 */
  delta: DecisionDelta;
}

/** 空状态 */
export function emptyDecisionOutboxState(): DecisionOutboxState {
  return { version: 1, entries: {} };
}

/** 决策身份（跨会话去重：同一决策只保留一条） */
export function decisionDeltaIdentity(delta: DecisionDelta): string {
  return [delta.kind, delta.statement.trim(), delta.rejectedAlternative?.trim() ?? ''].join(
    '\u0000',
  );
}

/** 批量文件名（身份集合哈希，重试同一批不重复落盘） */
export function decisionBatchFileName(deltas: readonly DecisionDelta[]): string {
  const identity = deltas
    .map(decisionDeltaIdentity)
    .sort()
    .join('\u0001');
  const digest = createHash('sha256').update(identity).digest('hex').slice(0, 32);
  return `${DECISION_BATCH_FILE_PREFIX}${digest}.json`;
}

/** 指数退避（1s → 2s → 4s → 8s …，封顶 5min） */
export function computeDecisionOutboxBackoff(attempts: number): number {
  const attempt = Math.max(1, Math.floor(attempts));
  return Math.min(
    DECISION_OUTBOX_BACKOFF_BASE_MS * 2 ** (attempt - 1),
    DECISION_OUTBOX_BACKOFF_MAX_MS,
  );
}

/** 状态文件键（相对队列根，统一正斜杠） */
export function decisionOutboxFileKey(root: string, file: string): string {
  return path.relative(root, file).split(path.sep).join('/');
}

/** 未提交文件是否过期 */
export function isDecisionOutboxExpired(mtimeMs: number, nowMs: number): boolean {
  return mtimeMs < nowMs - DECISION_OUTBOX_TTL_MS;
}

/** 隔离文件是否超过保留期 */
export function isDecisionOutboxQuarantineExpired(mtimeMs: number, nowMs: number): boolean {
  return mtimeMs < nowMs - DECISION_OUTBOX_QUARANTINE_TTL_MS;
}

/** 是否为普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 解析单条决策（结构校验，失败返回 null） */
export function parseQueuedDecisionDelta(value: unknown): DecisionDelta | null {
  if (!isRecord(value) || value.v !== 1) {
    return null;
  }
  if (typeof value.statement !== 'string' || !value.statement.trim()) {
    return null;
  }
  if (typeof value.sessionId !== 'string' || !value.sessionId) {
    return null;
  }
  if (typeof value.ts !== 'number' || !Number.isFinite(value.ts)) {
    return null;
  }
  if (
    typeof value.kind !== 'string' ||
    !(DECISION_DELTA_KINDS as readonly string[]).includes(value.kind)
  ) {
    return null;
  }
  if (
    typeof value.source !== 'string' ||
    !(DECISION_DELTA_SOURCES as readonly string[]).includes(value.source)
  ) {
    return null;
  }
  const friction = parseFriction(value.friction);
  if (!friction) {
    return null;
  }
  // info 越界/非法发布序安全回退为「无发布序」，不隔离整份文件
  const sequence = isDecisionSequence(value.sequence) ? value.sequence : undefined;
  return {
    v: 1,
    kind: value.kind as DecisionDeltaKind,
    statement: value.statement.trim(),
    ...(typeof value.rejectedAlternative === 'string' && value.rejectedAlternative.trim()
      ? { rejectedAlternative: value.rejectedAlternative.trim() }
      : {}),
    ...(typeof value.rationale === 'string' && value.rationale.trim()
      ? { rationale: value.rationale.trim() }
      : {}),
    source: value.source as DecisionDeltaSource,
    evidence: typeof value.evidence === 'string' ? value.evidence : '',
    friction,
    sessionId: value.sessionId,
    ts: value.ts,
    ...(sequence !== undefined ? { sequence } : {}),
  };
}

/**
 * 解析队列文件内容（兼容单条 v1 与批量 v2）
 *
 * @param raw 文件文本
 * @returns 决策数组；结构不合法返回 null（调用方隔离该文件）
 */
export function parseDecisionQueuePayload(raw: string): DecisionDelta[] | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      const deltas = parsed
        .map(parseQueuedDecisionDelta)
        .filter((delta): delta is DecisionDelta => delta !== null);
      return deltas.length > 0 ? deltas : null;
    }
    if (!isRecord(parsed)) {
      return null;
    }
    if (parsed.v === 2 && Array.isArray(parsed.deltas)) {
      const deltas = parsed.deltas
        .map(parseQueuedDecisionDelta)
        .filter((delta): delta is DecisionDelta => delta !== null);
      return deltas.length > 0 ? deltas : null;
    }
    const single = parseQueuedDecisionDelta(parsed);
    return single ? [single] : null;
  } catch {
    return null;
  }
}

/** 解析状态文件（结构不合法回退为空状态） */
export function parseDecisionOutboxState(raw: unknown): DecisionOutboxState {
  if (!isRecord(raw) || raw.version !== 1 || !isRecord(raw.entries)) {
    return emptyDecisionOutboxState();
  }
  const entries: Record<string, DecisionOutboxEntryMeta> = {};
  for (const [key, value] of Object.entries(raw.entries)) {
    if (!isRecord(value)) {
      continue;
    }
    const attempts = Number(value.attempts);
    const nextAttemptAt = Number(value.nextAttemptAt);
    if (!Number.isFinite(attempts) || !Number.isFinite(nextAttemptAt)) {
      continue;
    }
    entries[key] = {
      attempts: Math.max(0, Math.floor(attempts)),
      nextAttemptAt,
      ...(typeof value.lastError === 'string' ? { lastError: value.lastError } : {}),
    };
  }
  return { version: 1, entries };
}

/** 批量文件结构（v2） */
export interface DecisionBatchPayload {
  /** 结构版本 */
  v: 2;
  /** 本批决策 */
  deltas: DecisionDelta[];
}
