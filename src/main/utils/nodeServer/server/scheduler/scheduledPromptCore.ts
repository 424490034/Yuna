/**
 * scheduledPromptCore — 通用定时提示调度纯核
 *
 * 负责到期判定、忙时固定退避、结果收敛、取消与列表视图；无 IO，全部可单测。
 * 时间表达式解析见 scheduledPromptTimeCore。
 */

import { SCHEDULED_PROMPT_BUSY_RETRY_MS } from './scheduledPromptConstants';
import type {
  ScheduledPromptTask,
  ScheduledPromptView,
} from './scheduledPromptTypes';

export {
  isScheduledPromptSource,
  parseClockMinuteOfDay,
  parseDurationMs,
  parseScheduledWhen,
  resolveClockDueAt,
  resolveUsageDueAt,
} from './scheduledPromptTimeCore';
export type { ScheduledWhenParse } from './scheduledPromptTimeCore';

/** 到期判定动作 */
export type ScheduledPromptDueDecision =
  | { action: 'none' }
  | { action: 'wait' }
  | { action: 'deliver' }
  | { action: 'retry'; retryAt: number };

/** 判定定时提示当前应执行的动作 */
export function evaluateScheduledPromptDue(
  task: ScheduledPromptTask,
  now: number,
  busy: boolean,
): ScheduledPromptDueDecision {
  if (task.status !== 'pending') {
    return { action: 'none' };
  }
  if (task.dueAt > now) {
    return { action: 'wait' };
  }
  if (busy) {
    return { action: 'retry', retryAt: now + SCHEDULED_PROMPT_BUSY_RETRY_MS };
  }
  return { action: 'deliver' };
}

/** 忙时退避：固定延迟后重试 */
export function applyScheduledPromptRetry(
  task: ScheduledPromptTask,
  now: number,
): ScheduledPromptTask {
  return {
    ...task,
    dueAt: now + SCHEDULED_PROMPT_BUSY_RETRY_MS,
    lastAttemptAt: now,
    attemptCount: task.attemptCount + 1,
    updatedAt: now,
  };
}

/** 收敛投递结果（成功已送达，失败保留原因） */
export function applyScheduledPromptResult(params: {
  /** 原任务 */
  task: ScheduledPromptTask;
  /** 是否成功 */
  ok: boolean;
  /** 当前时间戳 */
  now: number;
  /** 失败原因 */
  error?: string | null;
  /** 投递线程 id */
  threadId?: string | null;
}): ScheduledPromptTask {
  const error = params.ok
    ? null
    : params.error?.trim() || '定时提示执行失败';
  return {
    ...params.task,
    status: params.ok ? 'delivered' : 'failed',
    deliveredAt: params.ok ? params.now : params.task.deliveredAt,
    threadId: params.threadId ?? params.task.threadId,
    lastError: error,
    lastAttemptAt: params.now,
    attemptCount: params.task.attemptCount + 1,
    updatedAt: params.now,
  };
}

/** 取消待执行任务；非 pending 原样返回 */
export function cancelScheduledPrompt(
  task: ScheduledPromptTask,
  now: number,
): ScheduledPromptTask {
  if (task.status !== 'pending') {
    return task;
  }
  return { ...task, status: 'cancelled', updatedAt: now };
}

/** 生成待执行列表视图（按触发时间升序） */
export function listScheduledPrompts(
  tasks: readonly ScheduledPromptTask[],
  now: number,
): ScheduledPromptView[] {
  return tasks
    .filter((task) => task.status === 'pending')
    .slice()
    .sort((left, right) => left.dueAt - right.dueAt)
    .map((task) => ({
      ...task,
      remainingMs: Math.max(0, task.dueAt - now),
    }));
}
