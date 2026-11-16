import { Storage } from '../../../../../utils/storage';
import type { DownloadTaskView } from '../types';

/** 重试队列存储键 */
export const RETRY_QUEUE_STORAGE_KEY = 'download-center:retry-queue';

/** 默认最大自动重试次数 */
export const DEFAULT_RETRY_MAX_ATTEMPTS = 3;

/** 默认首次重试延迟 */
export const DEFAULT_BASE_DELAY_MS = 5_000;

/** 默认最大重试延迟 */
export const DEFAULT_MAX_DELAY_MS = 5 * 60_000;

/** 队列调度间隔 */
export const RETRY_QUEUE_TICK_MS = 1_000;

/** 重试队列条目 */
export interface RetryQueueEntry {
  /** 任务标识 */
  gid: string;
  /** 跨 GID 变更的任务稳定标识 */
  key: string;
  /** 任务名称 */
  name: string;
  /** 已自动重试次数 */
  attempts: number;
  /** 下次重试时间 */
  nextAttemptAt: number;
  /** 最近错误 */
  lastError: string;
  /** 自动重试是否已用尽 */
  exhausted: boolean;
}

/** 持久化重试队列 */
export interface PersistedRetryQueue {
  /** 是否暂停 */
  paused: boolean;
  /** 队列条目 */
  entries: RetryQueueEntry[];
}

/**
 * 生成跨 GID 变更的任务稳定标识
 * 重试会移除原任务并以新 GID 重新添加，使用名称、目录与链接匹配同一条目
 * @param task 任务
 * @returns 稳定标识
 */
export const buildRetryKey = (task: DownloadTaskView): string =>
  [
    task.name.trim().toLowerCase(),
    task.dir.trim().toLowerCase(),
    [...task.uris].sort().join('\n'),
  ].join('\u0000');

/**
 * 校验并读取持久化队列
 * @returns 队列状态
 */
export const readRetryQueue = (): PersistedRetryQueue => {
  const stored = Storage.get<PersistedRetryQueue | null>(
    RETRY_QUEUE_STORAGE_KEY,
    null,
  );
  if (!stored || !Array.isArray(stored.entries)) {
    return { paused: false, entries: [] };
  }
  const entries = stored.entries.filter(
    (entry): entry is RetryQueueEntry =>
      Boolean(entry) &&
      typeof entry.gid === 'string' &&
      typeof entry.name === 'string' &&
      Number.isFinite(entry.attempts) &&
      Number.isFinite(entry.nextAttemptAt),
  );
  return {
    paused: Boolean(stored.paused),
    entries: entries.map((entry) => ({
      gid: entry.gid,
      key: typeof entry.key === 'string' && entry.key ? entry.key : entry.gid,
      name: entry.name,
      attempts: Math.max(0, Math.floor(entry.attempts)),
      nextAttemptAt: entry.nextAttemptAt,
      lastError: typeof entry.lastError === 'string' ? entry.lastError : '',
      exhausted: Boolean(entry.exhausted),
    })),
  };
};

/**
 * 计算第 n 次重试前的退避时间
 * @param attempts 已重试次数
 * @param baseDelayMs 基础延迟
 * @param maxDelayMs 最大延迟
 * @returns 延迟毫秒数
 */
export const computeRetryDelay = (
  attempts: number,
  baseDelayMs = DEFAULT_BASE_DELAY_MS,
  maxDelayMs = DEFAULT_MAX_DELAY_MS,
): number => Math.min(maxDelayMs, baseDelayMs * 2 ** attempts);

/**
 * 判断失败任务是否允许自动重试
 * @param task 任务
 * @returns 是否允许
 */
export const isAutoRetryable = (task: DownloadTaskView): boolean =>
  task.status === 'error' && task.errorDiagnosis?.retryable !== false;
