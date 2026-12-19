/** IDE 线程快照中的 DSH 会话日志持久适配。 */
import type { DshSessionEvent } from '../../../../../shared/ide/dshSessionEventTypes';
import {
  appendDshSessionEvent,
  validateDshSessionEventLog,
  type DshSessionEventDraft,
} from '../../../../../shared/ide/dshSessionEventLog';

/** 无效日志隔离记录；原始值保留到磁盘，便于诊断与人工恢复。 */
export interface DshSessionEventIssue {
  readonly error: string;
  readonly raw: unknown;
}

/** IDE 快照内承载的 DSH 日志与损坏隔离区。 */
export interface DshSessionSnapshotFields {
  readonly events: Record<string, DshSessionEvent[]>;
  readonly issues: Record<string, DshSessionEventIssue>;
}

/** 规范化旧快照和当前快照中的 DSH 日志字段。 */
export function normalizeDshSessionSnapshotFields(
  rawEvents: unknown,
  rawIssues: unknown,
): DshSessionSnapshotFields {
  const events: Record<string, DshSessionEvent[]> = {};
  const issues: Record<string, DshSessionEventIssue> = {};
  if (isRecord(rawEvents)) {
    for (const [threadId, value] of Object.entries(rawEvents)) {
      try {
        events[threadId] = validateDshSessionEventLog(value);
      } catch (error) {
        issues[threadId] = {
          error: error instanceof Error ? error.message : String(error),
          raw: value,
        };
      }
    }
  }
  if (isRecord(rawIssues)) {
    for (const [threadId, value] of Object.entries(rawIssues)) {
      if (events[threadId] !== undefined || issues[threadId] !== undefined) continue;
      issues[threadId] = normalizeIssue(value);
    }
  }
  return { events, issues };
}

/** 判断值是否可作为线程映射。 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 规范化已隔离日志，缺失错误文本时仍保留原始载荷。 */
function normalizeIssue(value: unknown): DshSessionEventIssue {
  if (isRecord(value) && typeof value.error === 'string' && Object.hasOwn(value, 'raw')) {
    return { error: value.error, raw: value.raw };
  }
  return { error: 'invalid DSH session event log', raw: value };
}

/** 读取线程日志；损坏日志拒绝被当作空日志覆盖。 */
export function readDshSessionLog(
  fields: DshSessionSnapshotFields,
  threadId: string,
): readonly DshSessionEvent[] {
  if (fields.issues[threadId]) throw new Error('dsh-session-log-invalid');
  return fields.events[threadId] ?? [];
}

/** 追加一条真实事件并返回新的映射；原对象保持只读。 */
export function appendDshSessionSnapshotEvent(
  fields: DshSessionSnapshotFields,
  threadId: string,
  draft: DshSessionEventDraft,
): { fields: DshSessionSnapshotFields; event: DshSessionEvent } {
  const current = readDshSessionLog(fields, threadId);
  const appended = appendDshSessionEvent(current, draft);
  return {
    fields: {
      events: { ...fields.events, [threadId]: [...appended.log] },
      issues: fields.issues,
    },
    event: appended.event,
  };
}

/** 删除线程日志与隔离记录，防止线程 id 复用时串用历史。 */
export function deleteDshSessionSnapshotThread(
  fields: DshSessionSnapshotFields,
  threadId: string,
): DshSessionSnapshotFields {
  const events = { ...fields.events };
  const issues = { ...fields.issues };
  delete events[threadId];
  delete issues[threadId];
  return { events, issues };
}
