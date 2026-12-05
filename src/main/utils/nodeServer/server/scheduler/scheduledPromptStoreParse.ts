/**
 * scheduledPromptStoreParse — 通用定时提示表行解析
 *
 * JSON 列宽松解析与行映射；kind 固定 prompt，损坏状态回退安全默认值。
 */

import { isScheduledPromptSource } from './scheduledPromptTimeCore';
import type {
  ScheduledPromptSource,
  ScheduledPromptStatus,
  ScheduledPromptTask,
} from './scheduledPromptTypes';

/** 合法任务状态集合 */
const STATUSES: ReadonlySet<string> = new Set([
  'pending',
  'delivered',
  'cancelled',
  'failed',
]);

/** 定时提示表行结构 */
export interface ScheduledPromptRow {
  /** 自增主键 */
  id: number;
  /** 任务唯一标识 */
  taskId: string;
  /** 任务类型 */
  kind: string;
  /** 提示词正文 */
  prompt: string;
  /** 触发来源 */
  source: string;
  /** 原始时间表达式 */
  expression: string;
  /** 触发时间戳 */
  dueAt: number;
  /** 任务状态 */
  status: string;
  /** 投递线程 id */
  threadId: string | null;
  /** 已尝试次数 */
  attemptCount: number;
  /** 最近尝试时间 */
  lastAttemptAt: number | null;
  /** 最近失败原因 */
  lastError: string | null;
  /** 成功投递时间 */
  deliveredAt: number | null;
  /** 创建时间戳 */
  createTime: number | null;
  /** 更新时间戳 */
  updateTime: number | null;
}

/** 读取非空字符串 */
function readStr(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** 读取有限数字 */
function readFiniteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** 收敛合法状态 */
function readStatus(value: unknown): ScheduledPromptStatus {
  const status = readStr(value);
  return STATUSES.has(status) ? (status as ScheduledPromptStatus) : 'pending';
}

/** 收敛合法来源 */
function readSource(value: unknown): ScheduledPromptSource {
  const source = readStr(value);
  return isScheduledPromptSource(source)
    ? (source as ScheduledPromptSource)
    : 'clock';
}

/** 行转定时提示任务 */
export function rowToScheduledPrompt(
  row: ScheduledPromptRow,
): ScheduledPromptTask {
  return {
    id: row.taskId,
    kind: 'prompt',
    prompt: readStr(row.prompt),
    source: readSource(row.source),
    expression: readStr(row.expression),
    dueAt: readFiniteNumber(row.dueAt) ?? 0,
    status: readStatus(row.status),
    threadId: readStr(row.threadId) || null,
    attemptCount: Math.max(0, readFiniteNumber(row.attemptCount) ?? 0),
    lastAttemptAt: readFiniteNumber(row.lastAttemptAt),
    lastError: readStr(row.lastError) || null,
    deliveredAt: readFiniteNumber(row.deliveredAt),
    createdAt: readFiniteNumber(row.createTime) ?? 0,
    updatedAt: readFiniteNumber(row.updateTime) ?? 0,
  };
}

/** 定时提示任务转行数据（保留 kind 以区分任务类型） */
export function scheduledPromptToRowData(
  task: ScheduledPromptTask,
): Record<string, unknown> {
  return {
    taskId: task.id,
    kind: task.kind,
    prompt: task.prompt,
    source: task.source,
    expression: task.expression,
    dueAt: task.dueAt,
    status: task.status,
    threadId: task.threadId,
    attemptCount: task.attemptCount,
    lastAttemptAt: task.lastAttemptAt,
    lastError: task.lastError,
    deliveredAt: task.deliveredAt,
  };
}
