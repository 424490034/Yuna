/**
 * Cron Job Type Definitions
 * Types for scheduled tasks
 */

import { ChannelType } from './channel';

export type CronJobDeliveryMode = 'none' | 'announce';

export interface CronJobDelivery {
  mode: CronJobDeliveryMode;
  channel?: ChannelType | string;
  to?: string;
  accountId?: string;
}

/**
 * Cron job target (where to send the result)
 */
export interface CronJobTarget {
  channelType: ChannelType | string;
  channelId: string;
  channelName: string;
  recipient?: string;
}

/**
 * Cron job last run info
 */
export interface CronJobLastRun {
  time: string;
  success: boolean;
  error?: string;
  duration?: number;
}

/**
 * Gateway CronSchedule object format
 */
export type CronSchedule =
  | { kind: 'at'; at: string }
  | { kind: 'every'; everyMs: number; anchorMs?: number }
  | { kind: 'cron'; expr: string; tz?: string };

/**
 * Cron job data structure
 * schedule can be a plain cron string or a Gateway CronSchedule object
 */
export interface CronJob {
  id: string;
  name: string;
  message: string;
  schedule: string | CronSchedule;
  delivery?: CronJobDelivery;
  target?: CronJobTarget;
  /* 关联的 Agent ID，为空时使用默认 Agent */
  agentId?: string;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
  lastRun?: CronJobLastRun;
  nextRun?: string;
  /** 指示数据来自磁盘回退（Gateway 不可用时的降级数据） */
  _fromFallback?: boolean;
}

/**
 * Input for creating a cron job from the UI.
 *
 * `schedule` 接受纯 cron 表达式字符串（由主进程归一化为 `{ kind: 'cron', expr }`）
 * 或结构化 Gateway CronSchedule 对象（如单次任务 `{ kind: 'at', at }`）。
 */
export interface CronJobCreateInput {
  name: string;
  message: string;
  schedule: string | CronSchedule;
  delivery?: CronJobDelivery;
  /* 关联的 Agent ID，为空时使用默认 Agent */
  agentId?: string;
  enabled?: boolean;
}

/**
 * Input for updating a cron job
 *
 * `schedule` 同创建入参，接受纯 cron 字符串或结构化 CronSchedule。
 */
export interface CronJobUpdateInput {
  name?: string;
  message?: string;
  schedule?: string | CronSchedule;
  delivery?: CronJobDelivery;
  /* 关联的 Agent ID，为空时使用默认 Agent */
  agentId?: string;
  enabled?: boolean;
}

/**
 * Schedule type for UI picker
 */
export type ScheduleType = 'daily' | 'weekly' | 'monthly' | 'interval' | 'custom';
