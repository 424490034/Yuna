import type { Aria2NotificationCategory } from '../../main/utils/aria2/types/monitor';
import { HttpError } from '../core/errors';
import type {
  HistoryQuery,
  HistoryStatusFilter,
  NotificationQuery,
  NotificationSilenceFilter,
} from './types';

/** 合法历史状态 */
const HISTORY_STATUS: HistoryStatusFilter[] = [
  'all',
  'complete',
  'error',
  'removed',
];

/** 合法通知分类 */
const NOTIFICATION_CATEGORY: Aria2NotificationCategory[] = [
  'task-complete',
  'task-error',
  'task-add',
  'task-start',
  'engine',
  'tracker',
  'plugin',
];

/** 合法静默过滤 */
const SILENCE_FILTERS: NotificationSilenceFilter[] = [
  'include',
  'exclude',
  'only',
];

/**
 * 读取非负整数查询参数
 * @param value 原始值
 * @param fallback 默认值
 * @param name 参数名
 * @param min 最小值
 * @returns 合法整数
 */
const readInt = (
  value: unknown,
  fallback: number,
  name: string,
  min: number,
): number => {
  if (value === undefined || value === null || value === '') {
    return fallback;
  }
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < min) {
    throw new HttpError(
      400,
      'INVALID_QUERY',
      `${name} 必须为不小于 ${min} 的整数`,
    );
  }
  return parsed;
};

/**
 * 读取可选时间戳参数
 * @param value 原始值
 * @param name 参数名
 * @returns 时间戳或 null
 */
const readTime = (value: unknown, name: string): number | null => {
  if (value === undefined || value === null || value === '') {
    return null;
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    throw new HttpError(400, 'INVALID_QUERY', `${name} 必须为非负整数时间戳`);
  }
  return parsed;
};

/**
 * 读取布尔查询参数
 * @param value 原始值
 * @param fallback 默认值
 * @returns 布尔值
 */
const readBooleanFlag = (value: unknown, fallback: boolean): boolean => {
  if (value === undefined || value === null || value === '') {
    return fallback;
  }
  const normalized = String(value).trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(normalized)) {
    return true;
  }
  if (['0', 'false', 'no', 'off'].includes(normalized)) {
    return false;
  }
  throw new HttpError(400, 'INVALID_QUERY', '布尔查询参数非法');
};

/**
 * 校验时间范围
 * @param from 起始时间
 * @param to 结束时间
 */
const assertRange = (from: number | null, to: number | null): void => {
  if (from !== null && to !== null && from > to) {
    throw new HttpError(400, 'INVALID_QUERY', 'from 不能大于 to');
  }
};

/**
 * 归一化历史查询参数
 * @param input 原始查询
 * @param maxLimit 数量上限
 * @returns 历史查询
 */
export const normalizeHistoryQuery = (
  input: Record<string, unknown>,
  maxLimit: number,
): HistoryQuery => {
  const rawStatus =
    typeof input.status === 'string' ? input.status.trim() : 'all';
  if (!HISTORY_STATUS.includes(rawStatus as HistoryStatusFilter)) {
    throw new HttpError(400, 'INVALID_QUERY', `status 非法：${rawStatus}`);
  }
  const offset = readInt(input.offset, 0, 'offset', 0);
  const limit = readInt(input.limit, Math.min(100, maxLimit), 'limit', 1);
  if (limit > maxLimit) {
    throw new HttpError(400, 'INVALID_QUERY', `limit 不能超过 ${maxLimit}`);
  }
  const from = readTime(input.from, 'from');
  const to = readTime(input.to, 'to');
  assertRange(from, to);
  return {
    offset,
    limit,
    status: rawStatus as HistoryStatusFilter,
    from,
    to,
  };
};

/**
 * 归一化通知查询参数
 * @param input 原始查询
 * @param maxLimit 数量上限
 * @returns 通知查询
 */
export const normalizeNotificationQuery = (
  input: Record<string, unknown>,
  maxLimit: number,
): NotificationQuery => {
  const offset = readInt(input.offset, 0, 'offset', 0);
  const limit = readInt(input.limit, Math.min(50, maxLimit), 'limit', 1);
  if (limit > maxLimit) {
    throw new HttpError(400, 'INVALID_QUERY', `limit 不能超过 ${maxLimit}`);
  }
  const rawSilence =
    typeof input.silence === 'string' ? input.silence.trim() : 'exclude';
  if (!SILENCE_FILTERS.includes(rawSilence as NotificationSilenceFilter)) {
    throw new HttpError(400, 'INVALID_QUERY', `silence 非法：${rawSilence}`);
  }
  const category =
    typeof input.category === 'string' && input.category.trim()
      ? input.category.trim()
      : null;
  if (
    category !== null &&
    !NOTIFICATION_CATEGORY.includes(category as Aria2NotificationCategory)
  ) {
    throw new HttpError(400, 'INVALID_QUERY', `category 非法：${category}`);
  }
  const from = readTime(input.from, 'from');
  const to = readTime(input.to, 'to');
  assertRange(from, to);
  const sinceId = readInt(input.since, 0, 'since', 0);
  return {
    offset,
    limit,
    unreadOnly: readBooleanFlag(input.unread, false),
    silence: rawSilence as NotificationSilenceFilter,
    category: category as Aria2NotificationCategory | null,
    from,
    to,
    sinceId: sinceId > 0 ? sinceId : null,
  };
};

/**
 * 解析活动天数
 * @param value 原始值
 * @param fallback 默认值
 * @param maxDays 最大天数
 * @returns 合法天数
 */
export const normalizeActivityDays = (
  value: unknown,
  fallback = 30,
  maxDays = 371,
): number => {
  const days = readInt(value, fallback, 'days', 1);
  if (days > maxDays) {
    throw new HttpError(400, 'INVALID_QUERY', `days 不能超过 ${maxDays}`);
  }
  return days;
};

/**
 * 解析传输统计时间范围
 * @param input 原始查询
 * @param now 当前时间
 * @returns 起止时间
 */
export const normalizeTransferRange = (
  input: Record<string, unknown>,
  now = Date.now(),
): { from: number; to: number } => {
  const rawFrom = readTime(input.from, 'from');
  const rawTo = readTime(input.to, 'to');
  if (rawFrom !== null || rawTo !== null) {
    assertRange(rawFrom, rawTo);
    return {
      from: rawFrom ?? 0,
      to: rawTo ?? now,
    };
  }
  const days = normalizeActivityDays(input.days, 1, 371);
  return {
    from: now - days * 24 * 60 * 60 * 1000,
    to: now,
  };
};
