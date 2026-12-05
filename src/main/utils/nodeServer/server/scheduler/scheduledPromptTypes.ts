/**
 * scheduledPromptTypes — 通用定时提示类型定义
 *
 * 定时提示与日报任务并存：以 kind 区分任务类型，仅承载一次性的提示词触发。
 */

/** 定时提示触发来源 */
export type ScheduledPromptSource = 'duration' | 'clock' | 'reset' | 'limit';

/** 定时提示状态 */
export type ScheduledPromptStatus =
  | 'pending'
  | 'delivered'
  | 'cancelled'
  | 'failed';

/** 定时提示任务定义 */
export interface ScheduledPromptTask {
  /** 任务 id */
  id: string;
  /** 任务类型（固定 prompt，用于与日报调度任务区分） */
  kind: 'prompt';
  /** 提示词正文 */
  prompt: string;
  /** 触发来源 */
  source: ScheduledPromptSource;
  /** 原始时间表达式 */
  expression: string;
  /** 触发时间戳 */
  dueAt: number;
  /** 任务状态 */
  status: ScheduledPromptStatus;
  /** 投递目标线程 id（首次投递时创建） */
  threadId: string | null;
  /** 已尝试次数（含忙时退避） */
  attemptCount: number;
  /** 最近一次尝试时间 */
  lastAttemptAt: number | null;
  /** 最近一次失败原因 */
  lastError: string | null;
  /** 成功投递时间 */
  deliveredAt: number | null;
  /** 创建时间 */
  createdAt: number;
  /** 更新时间 */
  updatedAt: number;
}

/** 定时提示列表视图 */
export interface ScheduledPromptView extends ScheduledPromptTask {
  /** 距触发剩余毫秒（已过期按 0 计） */
  remainingMs: number;
}

/** 新增定时提示入参 */
export interface ScheduledPromptAddInput {
  /** 提示词正文 */
  prompt: string;
  /** 时间表达式（2h30m / 14:05 / 7:30am / reset / limit） */
  when: string;
}

/** 额度窗口（reset/limit 触发依赖） */
export interface ScheduledPromptUsageWindow {
  /** 窗口标识 */
  id: string;
  /** 窗口重置时间戳 */
  resetsAt: number;
  /** 是否已耗尽 */
  exhausted: boolean;
}

/** 额度快照（reset/limit 触发依赖） */
export interface ScheduledPromptUsageSnapshot {
  /** 已知限流解除时间戳 */
  blockedUntil: number | null;
  /** 额度窗口列表 */
  windows: ScheduledPromptUsageWindow[];
}
