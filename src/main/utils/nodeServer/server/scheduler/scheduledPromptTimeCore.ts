/**
 * scheduledPromptTimeCore — 通用定时提示时间解析纯核
 *
 * 支持时长（2h30m）、时钟（14:05 / 7:30am）、额度重置（reset/limit）；
 * 时钟过去时顺延次日，全部无 IO，便于单测。
 */

import type {
  ScheduledPromptSource,
  ScheduledPromptUsageSnapshot,
} from './scheduledPromptTypes';

/** 时长表达式（可组合 h/m/s） */
const DURATION_PATTERN = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/i;

/** 24 小时制时钟表达式 */
const CLOCK_PATTERN = /^([01]?\d|2[0-3]):([0-5]\d)$/;

/** 12 小时制时钟表达式 */
const CLOCK_12H_PATTERN = /^(0?[1-9]|1[0-2]):([0-5]\d)\s*(am|pm)$/i;

/** 合法触发来源集合 */
const SOURCES: ReadonlySet<string> = new Set([
  'duration',
  'clock',
  'reset',
  'limit',
]);

/** 时间表达式解析结果 */
export type ScheduledWhenParse =
  | { ok: true; source: ScheduledPromptSource; dueAt: number }
  | { ok: false; error: string };

/** 判断来源是否合法 */
export function isScheduledPromptSource(value: string): boolean {
  return SOURCES.has(value);
}

/** 解析时长表达式为毫秒；非法或非正返回 null */
export function parseDurationMs(raw: string): number | null {
  const match = DURATION_PATTERN.exec(raw.trim());
  if (!match) {
    return null;
  }
  const [, hours, minutes, seconds] = match;
  if (hours === undefined && minutes === undefined && seconds === undefined) {
    return null;
  }
  const ms =
    Number(hours ?? 0) * 3_600_000 +
    Number(minutes ?? 0) * 60_000 +
    Number(seconds ?? 0) * 1_000;
  return ms > 0 ? ms : null;
}

/** 解析时钟表达式为当日分钟数；非法返回 null */
export function parseClockMinuteOfDay(raw: string): number | null {
  const value = raw.trim();
  const match12 = CLOCK_12H_PATTERN.exec(value);
  if (match12) {
    let hour = Number(match12[1]) % 12;
    if (match12[3].toLowerCase() === 'pm') {
      hour += 12;
    }
    return hour * 60 + Number(match12[2]);
  }
  const match24 = CLOCK_PATTERN.exec(value);
  if (match24) {
    return Number(match24[1]) * 60 + Number(match24[2]);
  }
  return null;
}

/** 计算时钟触发点：当天未到取当天，已过顺延次日 */
export function resolveClockDueAt(minuteOfDay: number, now: number): number {
  const date = new Date(now);
  date.setHours(Math.floor(minuteOfDay / 60), minuteOfDay % 60, 0, 0);
  if (date.getTime() > now) {
    return date.getTime();
  }
  const next = new Date(date);
  next.setDate(next.getDate() + 1);
  return next.getTime();
}

/** 解析额度触发点；无可用数据返回 null */
export function resolveUsageDueAt(
  source: 'reset' | 'limit',
  usage: ScheduledPromptUsageSnapshot | null,
  now: number,
): number | null {
  if (!usage) {
    return null;
  }
  const blocked =
    usage.blockedUntil !== null && usage.blockedUntil > now
      ? usage.blockedUntil
      : null;
  const windows = usage.windows.filter(
    (window) => Number.isFinite(window.resetsAt) && window.resetsAt > now,
  );
  if (source === 'reset') {
    // info reset 取已知 blockedUntil 与已耗尽窗口重置点的最晚值
    const exhausted = windows
      .filter((window) => window.exhausted)
      .map((window) => window.resetsAt);
    if (blocked !== null) {
      exhausted.push(blocked);
    }
    if (exhausted.length > 0) {
      return Math.max(...exhausted);
    }
    // info 无耗尽窗口时回退到最近的窗口重置点
    return windows.length > 0
      ? Math.min(...windows.map((window) => window.resetsAt))
      : null;
  }
  // info limit 取最近的额度边界（含 blockedUntil）
  const boundaries = windows.map((window) => window.resetsAt);
  if (blocked !== null) {
    boundaries.push(blocked);
  }
  return boundaries.length > 0 ? Math.min(...boundaries) : null;
}

/** 解析时间表达式为触发点 */
export function parseScheduledWhen(params: {
  /** 原始表达式 */
  when: string;
  /** 当前时间戳 */
  now: number;
  /** 额度快照（reset/limit 使用） */
  usage?: ScheduledPromptUsageSnapshot | null;
}): ScheduledWhenParse {
  const raw = params.when.trim();
  if (!raw) {
    return { ok: false, error: '时间表达式不能为空' };
  }
  const keyword = raw.toLowerCase();
  const usageSource: 'reset' | 'limit' | null =
    keyword === 'reset' ? 'reset' : keyword === 'limit' ? 'limit' : null;
  if (usageSource !== null) {
    const dueAt = resolveUsageDueAt(
      usageSource,
      params.usage ?? null,
      params.now,
    );
    if (dueAt === null) {
      return {
        ok: false,
        error:
          usageSource === 'reset'
            ? '当前没有可用的额度重置时间'
            : '当前没有可用的额度边界时间',
      };
    }
    return { ok: true, source: usageSource, dueAt };
  }
  const minuteOfDay = parseClockMinuteOfDay(raw);
  if (minuteOfDay !== null) {
    return {
      ok: true,
      source: 'clock',
      dueAt: resolveClockDueAt(minuteOfDay, params.now),
    };
  }
  const durationMs = parseDurationMs(raw);
  if (durationMs !== null) {
    return { ok: true, source: 'duration', dueAt: params.now + durationMs };
  }
  return { ok: false, error: `无法识别的时间表达式：${raw}` };
}
