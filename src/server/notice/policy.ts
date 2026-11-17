import type {
  Aria2NotificationCategory,
  Aria2NotificationSeverity,
} from '../../main/utils/aria2/types/monitor';
import { truncateText } from './text';
import type { TaskDto } from '../core/types';

/** 通知策略 */
export interface NoticePolicy {
  /** 通知总开关 */
  enabled: boolean;
  /** 完成通知开关 */
  taskComplete: boolean;
  /** 失败通知开关 */
  taskError: boolean;
  /** 全局静默：保留记录但默认不展示 */
  silent: boolean;
  /** 通知保留条数 */
  limit: number;
  /** 通知保留天数 */
  retentionDays: number;
}

/** 默认通知策略 */
export const DEFAULT_NOTICE_POLICY: NoticePolicy = {
  enabled: true,
  taskComplete: true,
  taskError: true,
  silent: false,
  limit: 500,
  retentionDays: 90,
};

/**
 * 解析布尔环境变量
 * @param raw 原始值
 * @param fallback 默认值
 * @returns 布尔值
 */
const readBoolean = (raw: string | undefined, fallback: boolean): boolean => {
  const value = (raw || '').trim().toLowerCase();
  if (!value) {
    return fallback;
  }
  if (['1', 'true', 'yes', 'on'].includes(value)) {
    return true;
  }
  if (['0', 'false', 'no', 'off'].includes(value)) {
    return false;
  }
  return fallback;
};

/**
 * 解析正整数环境变量
 * @param raw 原始值
 * @param fallback 默认值
 * @returns 正整数
 */
const readPositiveInt = (raw: string | undefined, fallback: number): number => {
  const value = Number((raw || '').trim());
  if (!Number.isInteger(value) || value < 1) {
    return fallback;
  }
  return value;
};

/**
 * 从环境变量加载通知策略
 * @param env 环境变量集合
 * @returns 通知策略
 */
export const loadNoticePolicy = (
  env: NodeJS.ProcessEnv = process.env,
): NoticePolicy => ({
  enabled: readBoolean(env.YUNA_NOTICE_ENABLED, DEFAULT_NOTICE_POLICY.enabled),
  taskComplete: readBoolean(
    env.YUNA_NOTICE_TASK_COMPLETE,
    DEFAULT_NOTICE_POLICY.taskComplete,
  ),
  taskError: readBoolean(
    env.YUNA_NOTICE_TASK_ERROR,
    DEFAULT_NOTICE_POLICY.taskError,
  ),
  silent: readBoolean(env.YUNA_NOTICE_SILENT, DEFAULT_NOTICE_POLICY.silent),
  limit: readPositiveInt(
    env.YUNA_NOTIFICATION_LIMIT,
    DEFAULT_NOTICE_POLICY.limit,
  ),
  retentionDays: readPositiveInt(
    env.YUNA_NOTIFICATION_RETENTION_DAYS,
    DEFAULT_NOTICE_POLICY.retentionDays,
  ),
});

/**
 * 判断任务终态是否应生成通知
 * @param policy 通知策略
 * @param category 通知分类
 * @returns 是否启用
 */
export const isNoticeCategoryEnabled = (
  policy: NoticePolicy,
  category: Aria2NotificationCategory,
): boolean => {
  if (!policy.enabled) {
    return false;
  }
  if (category === 'task-complete') {
    return policy.taskComplete;
  }
  if (category === 'task-error') {
    return policy.taskError;
  }
  return false;
};

/** 任务通知构建结果 */
export interface TaskTerminalNotification {
  /** 通知分类 */
  category: Aria2NotificationCategory;
  /** 通知级别 */
  severity: Aria2NotificationSeverity;
  /** 标题 */
  title: string;
  /** 正文 */
  body: string;
  /** 关联任务 GID */
  gid: string;
  /** 幂等键 */
  sourceKey: string;
  /** 创建时间 */
  createTime: number;
}

/**
 * 构建任务终态通知
 * @param task 任务快照
 * @param now 当前时间
 * @returns 通知内容，非终态返回 null
 */
export const buildTaskTerminalNotification = (
  task: TaskDto,
  now = Date.now(),
): TaskTerminalNotification | null => {
  if (!task.gid) {
    return null;
  }
  const complete = task.status === 'complete';
  const failed = task.status === 'error';
  if (!complete && !failed) {
    return null;
  }
  const category: Aria2NotificationCategory = complete
    ? 'task-complete'
    : 'task-error';
  const name = truncateText(task.name || task.gid, 120);
  const reason = truncateText(
    task.errorMessage || (task.errorCode ? `错误码 ${task.errorCode}` : ''),
    200,
  );
  return {
    category,
    severity: complete ? 'info' : 'error',
    title: complete ? '下载完成' : '下载失败',
    body: complete ? name : reason ? `${name}：${reason}` : name,
    gid: task.gid,
    sourceKey: `task:${task.gid}:${category}`,
    createTime: now,
  };
};

/**
 * 判断通知是否应当静默
 * @param policy 通知策略
 * @param category 通知分类
 * @returns 是否静默
 */
export const shouldSilenceNotice = (
  policy: NoticePolicy,
  category: Aria2NotificationCategory,
): boolean => {
  return policy.silent || !isNoticeCategoryEnabled(policy, category);
};
