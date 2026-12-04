import type { Aria2NotificationCategory } from '../types/monitor';

/** 通知偏好：站内、系统双通道独立开关 */
export interface Aria2NotificationPreferences {
  /** 任务通知总开关（同时约束站内与系统） */
  taskNotification: boolean;
  /** 站内完成通知 */
  notifyInAppOnComplete: boolean;
  /** 站内失败通知 */
  notifyInAppOnError: boolean;
  /** 系统接收通知 */
  notifyOnAdd: boolean;
  /** 系统开始通知 */
  notifyOnStart: boolean;
  /** 系统完成通知 */
  notifyOnComplete: boolean;
  /** 系统失败通知 */
  notifyOnError: boolean;
}

/** 默认通知偏好（全部开启） */
export const DEFAULT_NOTIFICATION_PREFERENCES: Aria2NotificationPreferences = {
  taskNotification: true,
  notifyInAppOnComplete: true,
  notifyInAppOnError: true,
  notifyOnAdd: true,
  notifyOnStart: true,
  notifyOnComplete: true,
  notifyOnError: true,
};

/** 读取布尔配置（非布尔值回退默认值） */
const readBoolean = (value: unknown, fallback: boolean): boolean =>
  typeof value === 'boolean' ? value : fallback;

/**
 * 归一化通知偏好
 * @param raw 原始配置
 * @returns 完整通知偏好
 */
export const normalizeNotificationPreferences = (
  raw?: Partial<Record<keyof Aria2NotificationPreferences, unknown>>,
): Aria2NotificationPreferences => ({
  taskNotification: readBoolean(
    raw?.taskNotification,
    DEFAULT_NOTIFICATION_PREFERENCES.taskNotification,
  ),
  notifyInAppOnComplete: readBoolean(
    raw?.notifyInAppOnComplete,
    DEFAULT_NOTIFICATION_PREFERENCES.notifyInAppOnComplete,
  ),
  notifyInAppOnError: readBoolean(
    raw?.notifyInAppOnError,
    DEFAULT_NOTIFICATION_PREFERENCES.notifyInAppOnError,
  ),
  notifyOnAdd: readBoolean(
    raw?.notifyOnAdd,
    DEFAULT_NOTIFICATION_PREFERENCES.notifyOnAdd,
  ),
  notifyOnStart: readBoolean(
    raw?.notifyOnStart,
    DEFAULT_NOTIFICATION_PREFERENCES.notifyOnStart,
  ),
  notifyOnComplete: readBoolean(
    raw?.notifyOnComplete,
    DEFAULT_NOTIFICATION_PREFERENCES.notifyOnComplete,
  ),
  notifyOnError: readBoolean(
    raw?.notifyOnError,
    DEFAULT_NOTIFICATION_PREFERENCES.notifyOnError,
  ),
});

/**
 * 计算站内通知需要隐藏的分类
 * 任务通知总开关关闭时隐藏全部任务阶段，否则仅按完成/失败细分开关隐藏
 * 引擎与 Tracker 故障始终保留
 * @param preferences 通知偏好
 * @returns 隐藏分类列表
 */
export const getHiddenNotificationKinds = (
  preferences: Aria2NotificationPreferences,
): Aria2NotificationCategory[] => {
  if (!preferences.taskNotification) {
    return ['task-add', 'task-start', 'task-complete', 'task-error'];
  }
  const hidden: Aria2NotificationCategory[] = [];
  if (!preferences.notifyInAppOnComplete) {
    hidden.push('task-complete');
  }
  if (!preferences.notifyInAppOnError) {
    hidden.push('task-error');
  }
  return hidden;
};

/**
 * 判断某分类是否允许发送系统通知
 * @param category 通知分类
 * @param preferences 通知偏好
 * @returns 是否允许
 */
export const isSystemNotificationEnabled = (
  category: Aria2NotificationCategory,
  preferences: Aria2NotificationPreferences,
): boolean => {
  if (category === 'task-add') {
    return preferences.taskNotification && preferences.notifyOnAdd;
  }
  if (category === 'task-start') {
    return preferences.taskNotification && preferences.notifyOnStart;
  }
  if (category === 'task-complete') {
    return preferences.taskNotification && preferences.notifyOnComplete;
  }
  if (category === 'task-error') {
    return preferences.taskNotification && preferences.notifyOnError;
  }
  if (category === 'engine' || category === 'tracker') {
    return preferences.notifyOnError;
  }
  return false;
};

/**
 * 构建通知隐藏分类过滤条件
 * @param hiddenKinds 隐藏分类
 * @returns SQL 片段与参数
 */
export const buildNotificationHiddenFilter = (
  hiddenKinds: readonly string[],
): { clause: string; params: string[] } => {
  if (hiddenKinds.length === 0) {
    return { clause: '', params: [] };
  }
  const placeholders = hiddenKinds.map(() => '?').join(', ');
  return {
    clause: ` AND category NOT IN (${placeholders})`,
    params: [...hiddenKinds],
  };
};

/**
 * 构建任务通知幂等键
 * @param category 通知分类
 * @param gid 任务标识
 * @returns 幂等键（无任务标识时返回空）
 */
export const buildTaskNotificationSourceKey = (
  category: Aria2NotificationCategory,
  gid: string,
): string => (gid ? `task:${gid}:${category}` : '');

/**
 * 构建周期性通知幂等键（引擎/Tracker，按分钟分桶）
 * @param category 通知分类
 * @param detail 详情
 * @param now 当前时间戳
 * @returns 幂等键
 */
export const buildPeriodicNotificationSourceKey = (
  category: Aria2NotificationCategory,
  detail: string,
  now: number,
): string => `${category}:${detail}:${Math.floor(now / 60000)}`;
