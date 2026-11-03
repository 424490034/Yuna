/**
 * schedulerCore — 自主任务调度纯核
 *
 * 负责每日时刻归一、下次/最近触发点计算、每日上限与补跑判定、
 * 运行结果收敛与记账滚动；无 IO、无 Electron 依赖，全部可单测。
 */

import type { SchedulerRunRecord, SchedulerTask } from './schedulerTypes';

/** 每日时刻格式（HH:mm，24 小时制） */
const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** 单任务每日最多时刻数 */
export const MAX_TIMES_PER_DAY = 3;

/** 最近运行记录保留条数 */
export const MAX_RECENT_RUNS = 5;

/** 单日毫秒数 */
const DAY_MS = 24 * 60 * 60 * 1000;

/** 运行结果摘要最大字符数 */
const RESULT_PREVIEW_MAX = 200;

/** 补跑/到点判定原因 */
export type SchedulerDueReason =
  | 'ok'
  | 'disabled'
  | 'empty-times'
  | 'daily-cap'
  | 'not-due';

/** 到点判定结果 */
export interface SchedulerDueDecision {
  /** 是否应执行 */
  run: boolean;
  /** 命中的触发点时间戳 */
  occurrence: number | null;
  /** 判定原因 */
  reason: SchedulerDueReason;
}

/** 两位数补零 */
function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

/** 时刻字符串转当日分钟数；非法返回 null */
function timeToMinutes(value: string): number | null {
  const match = TIME_PATTERN.exec(value.trim());
  if (!match) {
    return null;
  }
  return Number(match[1]) * 60 + Number(match[2]);
}

/** 归一时刻列表：过滤非法、去重、升序、截断到每日上限 */
export function normalizeTimes(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const unique = new Set<string>();
  for (const item of raw) {
    if (typeof item !== 'string') {
      continue;
    }
    const value = item.trim();
    if (TIME_PATTERN.test(value)) {
      unique.add(value);
    }
  }
  return [...unique].sort().slice(0, MAX_TIMES_PER_DAY);
}

/** 本地日期键（YYYY-MM-DD） */
export function dayKeyOf(now: number): string {
  const date = new Date(now);
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/** 本地当日零点时间戳 */
export function startOfLocalDay(now: number): number {
  const date = new Date(now);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/** 计算严格大于 now 的下一个每日触发点 */
export function nextOccurrence(
  times: readonly string[],
  now: number,
): number | null {
  const list = normalizeTimes(times);
  if (list.length === 0) {
    return null;
  }
  const dayStart = startOfLocalDay(now);
  let best: number | null = null;
  for (const offset of [0, 1]) {
    for (const time of list) {
      const minutes = timeToMinutes(time);
      if (minutes === null) {
        continue;
      }
      const ts = dayStart + offset * DAY_MS + minutes * 60 * 1000;
      if (ts > now && (best === null || ts < best)) {
        best = ts;
      }
    }
  }
  return best;
}

/** 计算小于等于 now 的最近一个每日触发点（跨天回看一天） */
export function latestDueOccurrence(
  times: readonly string[],
  now: number,
): number | null {
  const list = normalizeTimes(times);
  if (list.length === 0) {
    return null;
  }
  const dayStart = startOfLocalDay(now);
  let best: number | null = null;
  for (const offset of [0, 1]) {
    for (const time of list) {
      const minutes = timeToMinutes(time);
      if (minutes === null) {
        continue;
      }
      const ts = dayStart - offset * DAY_MS + minutes * 60 * 1000;
      if (ts <= now && (best === null || ts > best)) {
        best = ts;
      }
    }
  }
  return best;
}

/** 判定任务当前是否到点（含启动补跑与每日上限） */
export function evaluateTaskDue(
  task: SchedulerTask,
  now: number,
): SchedulerDueDecision {
  if (!task.enabled) {
    return { run: false, occurrence: null, reason: 'disabled' };
  }
  const times = normalizeTimes(task.times);
  if (times.length === 0) {
    return { run: false, occurrence: null, reason: 'empty-times' };
  }
  const today = dayKeyOf(now);
  const used =
    task.lastDayKey === today ? Math.max(0, Math.floor(task.lastDayCount)) : 0;
  if (used >= times.length) {
    return { run: false, occurrence: null, reason: 'daily-cap' };
  }
  const due = latestDueOccurrence(times, now);
  if (due === null) {
    return { run: false, occurrence: null, reason: 'not-due' };
  }
  const lastRunAt = task.lastRunAt ?? 0;
  if (due <= lastRunAt) {
    return { run: false, occurrence: null, reason: 'not-due' };
  }
  return { run: true, occurrence: due, reason: 'ok' };
}

/** 按指定日期键滚动计数（补跑计入触发点所属日期，不占用当日额度） */
export function rollDayCountFor(
  task: SchedulerTask,
  dayKey: string,
): { lastDayKey: string; lastDayCount: number } {
  const base = task.lastDayKey === dayKey ? Math.max(0, task.lastDayCount) : 0;
  return { lastDayKey: dayKey, lastDayCount: base + 1 };
}

/** 运行结束后滚动当日计数 */
export function rollDayCount(
  task: SchedulerTask,
  now: number,
): { lastDayKey: string; lastDayCount: number } {
  return rollDayCountFor(task, dayKeyOf(now));
}

/** 收敛单次运行结果（状态/错误/正文摘要） */
export function resolveRunOutcome(params: {
  ok: boolean;
  text: string;
  error?: string;
  timedOut?: boolean;
}): {
  status: 'completed' | 'failed';
  error: string | null;
  textPreview: string;
} {
  const text = params.text.trim();
  const textPreview =
    text.length > RESULT_PREVIEW_MAX
      ? `${text.slice(0, RESULT_PREVIEW_MAX)}…`
      : text;
  if (params.ok && !params.error && !params.timedOut) {
    return { status: 'completed', error: null, textPreview };
  }
  const error =
    params.error?.trim() || (params.timedOut ? '运行超时' : '运行失败');
  return { status: 'failed', error, textPreview };
}

/** 追加运行记录并裁剪到保留上限 */
export function appendRecentRun(
  records: readonly SchedulerRunRecord[],
  record: SchedulerRunRecord,
): SchedulerRunRecord[] {
  return [record, ...records].slice(0, MAX_RECENT_RUNS);
}
