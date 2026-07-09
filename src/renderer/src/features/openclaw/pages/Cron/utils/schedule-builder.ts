/**
 * Cron 调度构建器纯函数
 * 将 UI 调度表单状态与 cron 表达式 / 结构化 CronSchedule 互转，并预览下次运行时间。
 */

import type { CronJob, CronSchedule } from '../../../types/cron';

/** 调度模式：周期执行 / 单次执行 */
export type ScheduleMode = 'recurring' | 'once';

/** 周期类型：每小时 / 每天 / 工作日 / 每周 / 自定义 */
export type RecurrenceKind = 'hourly' | 'daily' | 'weekdays' | 'weekly' | 'custom';

/** 所有支持的周期类型 */
export const RECURRENCE_KINDS: RecurrenceKind[] = [
  'hourly',
  'daily',
  'weekdays',
  'weekly',
  'custom',
];

/** cron 周天映射（0=周日 … 6=周六） */
export const WEEKDAY_KEYS = [
  'sun',
  'mon',
  'tue',
  'wed',
  'thu',
  'fri',
  'sat',
] as const;

/** 周天中文标签 */
export const WEEKDAY_LABELS: Record<(typeof WEEKDAY_KEYS)[number], string> = {
  sun: '周日',
  mon: '周一',
  tue: '周二',
  wed: '周三',
  thu: '周四',
  fri: '周五',
  sat: '周六',
};

/** 调度表单状态 */
export interface ScheduleFormState {
  /** 调度模式 */
  mode: ScheduleMode;
  /** 周期类型 */
  recurrence: RecurrenceKind;
  /** 每天/工作日/每周的时间 HH:MM */
  timeOfDay: string;
  /** 每周的周天 0-6 */
  weekday: number;
  /** 每小时的第几分钟 0-59 */
  hourlyMinute: number;
  /** 自定义 cron 表达式 */
  customCron: string;
  /** 单次执行日期 YYYY-MM-DD */
  onceDate: string;
  /** 单次执行时间 HH:MM */
  onceTime: string;
}

/** 数字补零为两位字符串 */
function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/** Date 转 date input 值（YYYY-MM-DD） */
function toDateInputValue(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/** Date 转 time input 值（HH:MM） */
function toTimeInputValue(date: Date): string {
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

/** 默认调度表单状态（周期 / 每天 09:00，单次为当前日期 09:00） */
function defaultScheduleForm(): ScheduleFormState {
  const now = new Date();
  return {
    mode: 'recurring',
    recurrence: 'daily',
    timeOfDay: '09:00',
    weekday: 1,
    hourlyMinute: 0,
    customCron: '',
    onceDate: toDateInputValue(now),
    onceTime: '09:00',
  };
}

/** 判断字符串是否为纯数字 */
function isNum(value: string): boolean {
  return /^\d+$/.test(value);
}

export { computeNextRunPreviewFromForm } from './next-run-preview';

/** 将 cron 表达式解析为表单状态（识别 hourly/daily/weekdays/weekly/custom） */
function parseCronExprToForm(
  expr: string,
  base: ScheduleFormState,
): ScheduleFormState {
  const trimmed = expr.trim();
  const parts = trimmed.split(/\s+/);
  if (parts.length !== 5) {
    return { ...base, mode: 'recurring', recurrence: 'custom', customCron: trimmed };
  }
  const [minute, hour, dom, mon, dow] = parts;
  // 每小时第 N 分钟：N * * * *
  if (isNum(minute) && hour === '*' && dom === '*' && mon === '*' && dow === '*') {
    return {
      ...base,
      mode: 'recurring',
      recurrence: 'hourly',
      hourlyMinute: Math.min(59, Math.max(0, Number(minute))),
    };
  }
  // 每天/工作日/每周：M H * * [dow]
  if (isNum(minute) && isNum(hour) && dom === '*' && mon === '*') {
    const timeOfDay = `${pad2(Number(hour))}:${pad2(Number(minute))}`;
    if (dow === '*') {
      return { ...base, mode: 'recurring', recurrence: 'daily', timeOfDay };
    }
    if (dow === '1-5') {
      return { ...base, mode: 'recurring', recurrence: 'weekdays', timeOfDay };
    }
    if (isNum(dow) && Number(dow) >= 0 && Number(dow) <= 6) {
      return {
        ...base,
        mode: 'recurring',
        recurrence: 'weekly',
        weekday: Number(dow),
        timeOfDay,
      };
    }
  }
  return { ...base, mode: 'recurring', recurrence: 'custom', customCron: trimmed };
}

/** 将已有任务的 schedule 解析为表单状态（支持 string / CronSchedule） */
export function parseScheduleToForm(job?: CronJob): ScheduleFormState {
  const base = defaultScheduleForm();
  const schedule = job?.schedule;
  if (!schedule) return base;
  if (typeof schedule === 'string') {
    return schedule.trim() ? parseCronExprToForm(schedule, base) : base;
  }
  if (typeof schedule === 'object') {
    // 单次任务：{ kind: 'at', at: ISOString }
    if (schedule.kind === 'at' && typeof schedule.at === 'string') {
      const date = new Date(schedule.at);
      if (!Number.isNaN(date.getTime())) {
        return {
          ...base,
          mode: 'once',
          onceDate: toDateInputValue(date),
          onceTime: toTimeInputValue(date),
        };
      }
      return { ...base, mode: 'once' };
    }
    // 周期任务：{ kind: 'cron', expr }
    if (schedule.kind === 'cron' && typeof schedule.expr === 'string') {
      return parseCronExprToForm(schedule.expr, base);
    }
    // 间隔任务 every 不通过此构建器编辑，回退默认
    return base;
  }
  return base;
}

/** 根据表单状态构建提交用的调度值（string | CronSchedule） */
export function buildScheduleFromForm(
  form: ScheduleFormState,
): string | CronSchedule {
  // 单次任务：{ kind: 'at', at: ISOString }。防御性校验 onceDate，避免空值导致 Invalid Date
  if (form.mode === 'once') {
    if (!form.onceDate) {
      throw new Error('Invalid schedule: once date is required');
    }
    const dateTime = new Date(`${form.onceDate}T${form.onceTime || '00:00'}`);
    if (Number.isNaN(dateTime.getTime())) {
      throw new Error('Invalid schedule: once date/time is invalid');
    }
    return { kind: 'at', at: dateTime.toISOString() };
  }
  const [hourRaw, minuteRaw] = (form.timeOfDay || '09:00').split(':');
  const hour = Number(hourRaw);
  const minute = Number(minuteRaw);
  switch (form.recurrence) {
    case 'hourly':
      return `${form.hourlyMinute} * * * *`;
    case 'daily':
      return `${minute} ${hour} * * *`;
    case 'weekdays':
      return `${minute} ${hour} * * 1-5`;
    case 'weekly':
      return `${minute} ${hour} * * ${form.weekday}`;
    case 'custom':
    default:
      return form.customCron.trim();
  }
}

/** 获取单次执行日期对应的周天中文标签 */
export function getOnceWeekdayLabel(form: ScheduleFormState): string {
  if (!form.onceDate) return '';
  const date = new Date(`${form.onceDate}T00:00`);
  if (Number.isNaN(date.getTime())) return '';
  return WEEKDAY_LABELS[WEEKDAY_KEYS[date.getDay()]];
}
