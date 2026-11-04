/**
 * schedulerServiceCore — 调度服务纯逻辑
 *
 * 任务入参校验、保存模型构造、运行记账合并与列表视图派生；
 * 无 IO，便于单测与复用。
 */

import { v4 as uuidV4 } from 'uuid';
import {
  appendRecentRun,
  dayKeyOf,
  nextOccurrence,
  normalizeTimes,
  rollDayCountFor,
} from './schedulerCore';
import { parsePushTarget, parseSites } from './schedulerStore';
import type {
  SchedulerPushTarget,
  SchedulerRunRecord,
  SchedulerSiteId,
  SchedulerTask,
  SchedulerTaskSaveInput,
  SchedulerTaskView,
} from './schedulerTypes';

/** 任务名称最大字符数 */
const TASK_NAME_MAX = 60;

/** 校验通过后的规范化入参 */
export interface NormalizedTaskInput {
  /** 任务名称 */
  name: string;
  /** 每日时刻 */
  times: string[];
  /** 站点 */
  sites: SchedulerSiteId[];
  /** 推送目标 */
  pushTarget: SchedulerPushTarget | null;
}

/** 校验结果 */
export type TaskInputValidation =
  | { ok: true; value: NormalizedTaskInput }
  | { ok: false; error: string };

/** 校验并规范化任务入参 */
export function validateTaskInput(
  input: SchedulerTaskSaveInput,
): TaskInputValidation {
  const name = String(input.name ?? '').trim();
  if (!name) {
    return { ok: false, error: '任务名称不能为空' };
  }
  if (name.length > TASK_NAME_MAX) {
    return { ok: false, error: `任务名称不能超过 ${TASK_NAME_MAX} 个字符` };
  }
  const times = normalizeTimes(input.times);
  if (times.length === 0) {
    return { ok: false, error: '请至少配置一个每日时刻（HH:mm）' };
  }
  const sites = parseSites(input.sites);
  if (sites.length === 0) {
    return { ok: false, error: '请至少选择一个站点' };
  }
  const rawTarget = input.pushTarget ?? null;
  const pushTarget = rawTarget === null ? null : parsePushTarget(rawTarget);
  if (rawTarget !== null && pushTarget === null) {
    return { ok: false, error: '推送目标不合法' };
  }
  return { ok: true, value: { name, times, sites, pushTarget } };
}

/** 由入参构造保存后的任务定义 */
export function buildTaskFromInput(params: {
  input: SchedulerTaskSaveInput;
  existing: SchedulerTask | null;
  value: NormalizedTaskInput;
  now: number;
}): SchedulerTask {
  const { input, existing, value, now } = params;
  return {
    id: existing?.id ?? `sch.${uuidV4()}`,
    name: value.name,
    enabled: input.enabled ?? existing?.enabled ?? true,
    times: value.times,
    sites: value.sites,
    pushTarget: value.pushTarget,
    threadId: existing?.threadId ?? null,
    // info 新建任务以当前时间为上次运行，避免创建当天立即补跑历史时刻
    lastRunAt: existing?.lastRunAt ?? now,
    lastDayKey: existing?.lastDayKey ?? null,
    lastDayCount: existing?.lastDayCount ?? 0,
    lastStatus: existing?.lastStatus ?? null,
    lastError: existing?.lastError ?? null,
    lastResultText: existing?.lastResultText ?? null,
    recentRuns: existing?.recentRuns ?? [],
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
}

/** 合并一次运行结果到任务定义 */
export function applyRunRecord(params: {
  task: SchedulerTask;
  record: SchedulerRunRecord;
  now: number;
  threadId?: string | null;
  /** 触发点所属日期键（补跑按触发日计数；缺省按 now） */
  dayKey?: string;
}): SchedulerTask {
  const { task, record, now } = params;
  const day = rollDayCountFor(task, params.dayKey ?? dayKeyOf(now));
  return {
    ...task,
    threadId: params.threadId ?? task.threadId,
    lastRunAt: now,
    lastDayKey: day.lastDayKey,
    lastDayCount: day.lastDayCount,
    lastStatus: record.status,
    lastError: record.error,
    lastResultText: record.textPreview,
    recentRuns: appendRecentRun(task.recentRuns, record),
    updatedAt: now,
  };
}

/** 派生列表视图（运行态 + 下次触发时间） */
export function buildTaskView(
  task: SchedulerTask,
  now: number,
  running: boolean,
): SchedulerTaskView {
  return {
    ...task,
    running,
    nextRunAt: task.enabled ? nextOccurrence(task.times, now) : null,
  };
}
