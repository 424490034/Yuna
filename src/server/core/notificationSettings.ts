import {
  DEFAULT_SILENT_HOURS,
  DEFAULT_UNREAD_POLICY,
  isClockTime,
  type NotificationUnreadPolicy,
  type SilentHoursSettings,
} from '../notice/preferences';
import {
  DEFAULT_NOTICE_POLICY,
  MAX_NOTICE_DURATION_SEC,
  MIN_NOTICE_DURATION_SEC,
  loadNoticePolicy,
  type NoticePolicy,
} from '../notice/policy';
import { HttpError } from './errors';

/** 通知偏好设置 */
export interface NotificationSettings {
  /** 通知总开关 */
  enabled: boolean;
  /** 完成通知开关 */
  taskComplete: boolean;
  /** 失败通知开关 */
  taskError: boolean;
  /** 系统通知开关（engine/tracker/task-add） */
  system: boolean;
  /** 插件通知开关 */
  plugin: boolean;
  /** 全局静默开关 */
  silent: boolean;
  /** 系统与插件通知默认聚合时长（秒） */
  durationSec: number;
  /** 静默时段设置 */
  silentHours: SilentHoursSettings;
  /** 未读策略 */
  unreadPolicy: NotificationUnreadPolicy;
}

/** 通知聚合时长下限（秒） */
export const MIN_NOTIFICATION_DURATION_SEC = MIN_NOTICE_DURATION_SEC;

/** 通知聚合时长上限（秒） */
export const MAX_NOTIFICATION_DURATION_SEC = MAX_NOTICE_DURATION_SEC;

/** 通知布尔字段 */
const NOTIFICATION_BOOLEAN_KEYS = [
  'enabled',
  'taskComplete',
  'taskError',
  'system',
  'plugin',
  'silent',
] as const;

/** 通知布尔字段名 */
type NotificationBooleanKey = (typeof NOTIFICATION_BOOLEAN_KEYS)[number];

/**
 * 从通知策略提取可持久化偏好
 * @param policy 通知策略
 * @returns 通知偏好
 */
const toNotificationSettings = (
  policy: NoticePolicy,
): NotificationSettings => ({
  enabled: policy.enabled,
  taskComplete: policy.taskComplete,
  taskError: policy.taskError,
  system: policy.system,
  plugin: policy.plugin,
  silent: policy.silent,
  durationSec: policy.durationSec,
  silentHours: { ...policy.silentHours },
  unreadPolicy: { ...policy.unreadPolicy },
});

/**
 * 创建默认通知偏好，环境变量作为默认值来源
 * @param env 环境变量集合
 * @returns 通知偏好
 */
export const createDefaultNotificationSettings = (
  env: NodeJS.ProcessEnv = process.env,
): NotificationSettings => toNotificationSettings(loadNoticePolicy(env));

/**
 * 断言通知补丁为对象
 * @param value 原始值
 * @returns 通知补丁对象
 */
const readNotificationRecord = (
  value: unknown,
): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new HttpError(400, 'INVALID_NOTIFICATIONS', 'notifications 必须为对象');
  }
  return value as Record<string, unknown>;
};

/**
 * 读取通知布尔字段
 * @param record 原始通知对象
 * @param key 字段名
 * @param fallback 默认值
 * @returns 布尔值
 */
const readNotificationBoolean = (
  record: Record<string, unknown>,
  key: NotificationBooleanKey,
  fallback: boolean,
): boolean => {
  if (!Object.prototype.hasOwnProperty.call(record, key)) {
    return fallback;
  }
  const raw = record[key];
  if (typeof raw !== 'boolean') {
    throw new HttpError(
      400,
      'INVALID_NOTIFICATIONS',
      `notifications.${key} 必须为布尔值`,
    );
  }
  return raw;
};

/**
 * 读取通知聚合时长
 * @param record 原始通知对象
 * @param fallback 默认值
 * @returns 合法秒数
 */
const readNotificationDuration = (
  record: Record<string, unknown>,
  fallback: number,
): number => {
  if (!Object.prototype.hasOwnProperty.call(record, 'durationSec')) {
    return fallback;
  }
  const raw = record.durationSec;
  if (
    typeof raw !== 'number' ||
    !Number.isInteger(raw) ||
    raw < MIN_NOTIFICATION_DURATION_SEC ||
    raw > MAX_NOTIFICATION_DURATION_SEC
  ) {
    throw new HttpError(
      400,
      'INVALID_NOTIFICATIONS',
      `notifications.durationSec 必须为 ${MIN_NOTIFICATION_DURATION_SEC} 到 ${MAX_NOTIFICATION_DURATION_SEC} 的整数`,
    );
  }
  return raw;
};

/**
 * 读取静默时段配置，缺失字段沿用默认值
 * @param value 原始值
 * @param fallback 默认值
 * @returns 合法静默时段
 */
export const normalizeSilentHours = (
  value: unknown,
  fallback: SilentHoursSettings = DEFAULT_SILENT_HOURS,
): SilentHoursSettings => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new HttpError(
      400,
      'INVALID_NOTIFICATIONS',
      'notifications.silentHours 必须为对象',
    );
  }
  const record = value as Record<string, unknown>;
  const enabled = Object.prototype.hasOwnProperty.call(record, 'enabled')
    ? readNotificationBoolean(
        { enabled: record.enabled },
        'enabled',
        fallback.enabled,
      )
    : fallback.enabled;
  const readClock = (key: 'start' | 'end'): string => {
    if (!Object.prototype.hasOwnProperty.call(record, key)) {
      return fallback[key];
    }
    const raw = record[key];
    if (!isClockTime(raw)) {
      throw new HttpError(
        400,
        'INVALID_NOTIFICATIONS',
        `notifications.silentHours.${key} 必须为 HH:mm 时间`,
      );
    }
    return raw;
  };
  return { enabled, start: readClock('start'), end: readClock('end') };
};

/**
 * 读取未读策略，缺失字段沿用默认值
 * @param value 原始值
 * @param fallback 默认值
 * @returns 合法未读策略
 */
export const normalizeUnreadPolicy = (
  value: unknown,
  fallback: NotificationUnreadPolicy = DEFAULT_UNREAD_POLICY,
): NotificationUnreadPolicy => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new HttpError(
      400,
      'INVALID_NOTIFICATIONS',
      'notifications.unreadPolicy 必须为对象',
    );
  }
  const record = value as Record<string, unknown>;
  return {
    byDefault: readNotificationBoolean(
      record,
      'byDefault' as NotificationBooleanKey,
      fallback.byDefault,
    ),
    silentUnread: readNotificationBoolean(
      record,
      'silentUnread' as NotificationBooleanKey,
      fallback.silentUnread,
    ),
  };
};

/**
 * 校验并归一化通知偏好补丁，仅返回提交字段
 * @param value 原始通知偏好补丁
 * @returns 合法通知偏好补丁
 */
export const normalizeNotificationSettingsPatch = (
  value: unknown,
): Partial<NotificationSettings> => {
  const record = readNotificationRecord(value);
  const patch: Partial<NotificationSettings> = {};
  for (const key of NOTIFICATION_BOOLEAN_KEYS) {
    if (Object.prototype.hasOwnProperty.call(record, key)) {
      patch[key] = readNotificationBoolean(record, key, false);
    }
  }
  if (Object.prototype.hasOwnProperty.call(record, 'durationSec')) {
    patch.durationSec = readNotificationDuration(record, 0);
  }
  if (Object.prototype.hasOwnProperty.call(record, 'silentHours')) {
    patch.silentHours = normalizeSilentHours(record.silentHours);
  }
  if (Object.prototype.hasOwnProperty.call(record, 'unreadPolicy')) {
    patch.unreadPolicy = normalizeUnreadPolicy(record.unreadPolicy);
  }
  return patch;
};

/**
 * 在现有通知偏好上合并补丁，支持嵌套字段局部更新
 * @param current 当前通知偏好
 * @param value 通知偏好补丁
 * @returns 合并后的通知偏好
 */
export const mergeNotificationSettings = (
  current: NotificationSettings,
  value: unknown,
): NotificationSettings => {
  const record = readNotificationRecord(value);
  const next: NotificationSettings = {
    ...current,
    silentHours: { ...current.silentHours },
    unreadPolicy: { ...current.unreadPolicy },
  };
  for (const key of NOTIFICATION_BOOLEAN_KEYS) {
    next[key] = readNotificationBoolean(record, key, current[key]);
  }
  next.durationSec = readNotificationDuration(record, current.durationSec);
  if (Object.prototype.hasOwnProperty.call(record, 'silentHours')) {
    next.silentHours = normalizeSilentHours(
      record.silentHours,
      current.silentHours,
    );
  }
  if (Object.prototype.hasOwnProperty.call(record, 'unreadPolicy')) {
    next.unreadPolicy = normalizeUnreadPolicy(
      record.unreadPolicy,
      current.unreadPolicy,
    );
  }
  return next;
};

/**
 * 校验并归一化通知偏好，缺失字段回退默认值
 * @param value 原始通知偏好
 * @returns 合法通知偏好
 */
export const normalizeNotificationSettings = (
  value: unknown,
): NotificationSettings =>
  mergeNotificationSettings(toNotificationSettings(DEFAULT_NOTICE_POLICY), value);
