/**
 * Cron 调度下次运行时间预览
 * 根据调度表单状态或 cron 表达式估算下次运行时间（基于本地时区）。
 */

import type { ScheduleFormState } from './schedule-builder';

/** 判断字符串是否为纯数字 */
function isNum(value: string): boolean {
  return /^\d+$/.test(value);
}

/** 估算 cron 表达式的下次运行时间（自定义模式兜底） */
function estimateNextRun(scheduleExpr: string): string | null {
  const now = new Date();
  const next = new Date(now.getTime());

  if (scheduleExpr === '* * * * *') {
    next.setSeconds(0, 0);
    next.setMinutes(next.getMinutes() + 1);
    return next.toLocaleString();
  }
  if (scheduleExpr === '*/5 * * * *') {
    const delta = 5 - (next.getMinutes() % 5 || 5);
    next.setSeconds(0, 0);
    next.setMinutes(next.getMinutes() + delta);
    return next.toLocaleString();
  }
  if (scheduleExpr === '*/15 * * * *') {
    const delta = 15 - (next.getMinutes() % 15 || 15);
    next.setSeconds(0, 0);
    next.setMinutes(next.getMinutes() + delta);
    return next.toLocaleString();
  }
  if (scheduleExpr === '0 * * * *') {
    next.setMinutes(0, 0, 0);
    next.setHours(next.getHours() + 1);
    return next.toLocaleString();
  }
  const parts = scheduleExpr.trim().split(/\s+/);
  if (parts.length === 5) {
    const [minute, hour, dom, mon, dow] = parts;
    if (
      isNum(minute) && isNum(hour) && dom === '*' && mon === '*'
      && (dow === '*' || dow === '1-5' || (isNum(dow) && Number(dow) <= 6))
    ) {
      next.setHours(Number(hour), Number(minute), 0, 0);
      if (next <= now) next.setDate(next.getDate() + 1);
      return next.toLocaleString();
    }
  }
  return null;
}

/** 根据表单状态预览下次运行时间 */
export function computeNextRunPreviewFromForm(
  form: ScheduleFormState,
): string | null {
  const now = new Date();
  // 单次任务：直接显示选定时间
  if (form.mode === 'once') {
    const dateTime = new Date(`${form.onceDate}T${form.onceTime || '00:00'}`);
    return Number.isNaN(dateTime.getTime()) ? null : dateTime.toLocaleString();
  }
  const [hourRaw, minuteRaw] = (form.timeOfDay || '09:00').split(':');
  const hour = Number(hourRaw);
  const minute = Number(minuteRaw);
  const next = new Date(now.getTime());
  next.setSeconds(0, 0);
  switch (form.recurrence) {
    case 'hourly': {
      next.setMinutes(form.hourlyMinute);
      if (next <= now) next.setHours(next.getHours() + 1);
      return next.toLocaleString();
    }
    case 'daily': {
      next.setHours(hour, minute, 0, 0);
      if (next <= now) next.setDate(next.getDate() + 1);
      return next.toLocaleString();
    }
    case 'weekdays': {
      next.setHours(hour, minute, 0, 0);
      while (next <= now || next.getDay() === 0 || next.getDay() === 6) {
        next.setDate(next.getDate() + 1);
        next.setHours(hour, minute, 0, 0);
      }
      return next.toLocaleString();
    }
    case 'weekly': {
      next.setHours(hour, minute, 0, 0);
      const dayDelta = (form.weekday - next.getDay() + 7) % 7;
      next.setDate(next.getDate() + dayDelta);
      if (next <= now) next.setDate(next.getDate() + 7);
      return next.toLocaleString();
    }
    case 'custom':
    default:
      return estimateNextRun(form.customCron.trim());
  }
}
