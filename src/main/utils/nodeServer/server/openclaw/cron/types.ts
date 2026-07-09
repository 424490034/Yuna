/**
 * Cron 任务相关类型定义
 */

/** Cron 任务调度配置 */
export interface CronSchedule {
  /** 调度类型，如 'cron'、'interval' 等 */
  kind: string;
  /** Cron 表达式，如 '0 0 * * *' */
  expr?: string;
  /** 间隔时间（毫秒） */
  everyMs?: number;
  /** 指定执行时间 */
  at?: string;
  /** 时区 */
  tz?: string;
}

/** Cron 任务负载配置 */
export interface CronPayload {
  /** 负载类型，如 'agentTurn' */
  kind: string;
  /** 消息内容 */
  message?: string;
  /** 文本内容 */
  text?: string;
}

/** Cron 任务投递配置 */
export interface CronDelivery {
  /** 投递模式，如 'none'、'announce' */
  mode: string;
  /** 投递渠道，如 'dingtalk'、'wechat' */
  channel?: string;
  /** 投递目标接收者 */
  to?: string;
  /** 账户 ID */
  accountId?: string;
}

/** Cron 任务运行状态 */
export interface CronState {
  /** 下次执行时间（毫秒时间戳） */
  nextRunAtMs?: number;
  /** 当前运行开始时间（毫秒时间戳） */
  runningAtMs?: number;
  /** 上次执行时间（毫秒时间戳） */
  lastRunAtMs?: number;
  /** 上次执行状态，如 'ok'、'error' */
  lastStatus?: string;
  /** 上次执行错误信息 */
  lastError?: string;
  /** 上次执行耗时（毫秒） */
  lastDurationMs?: number;
}

/** Gateway 返回的 Cron 任务格式 */
export interface GatewayCronJob {
  /** 任务 ID */
  id: string;
  /** 任务名称 */
  name: string;
  /** 任务描述 */
  description?: string;
  /** 是否启用 */
  enabled: boolean;
  /** 创建时间（毫秒时间戳） */
  createdAtMs: number;
  /** 更新时间（毫秒时间戳） */
  updatedAtMs: number;
  /** 调度配置 */
  schedule: CronSchedule;
  /** 负载配置 */
  payload: CronPayload;
  /** 投递配置 */
  delivery?: CronDelivery;
  /** 关联的 Agent ID */
  agentId?: string;
  /** 会话目标类型 */
  sessionTarget?: string;
  /** 运行状态 */
  state: CronState;
}

/** 前端创建 Cron 任务请求格式 */
export interface CronCreateInput {
  /** 任务名称 */
  name: string;
  /** 消息内容 */
  message: string;
  /** 调度配置：纯 cron 表达式字符串或结构化 CronSchedule（at/every/cron） */
  schedule: string | CronSchedule;
  /** 投递配置 */
  delivery?: CronDelivery;
  /** 关联的 Agent ID，为空时使用默认 Agent */
  agentId?: string;
  /** 是否启用，默认为 true */
  enabled?: boolean;
}

/** 前端更新 Cron 任务请求格式 */
export interface CronUpdateInput {
  /** 任务名称 */
  name?: string;
  /** 消息内容 */
  message?: string;
  /** 调度配置：纯 cron 表达式字符串或结构化 CronSchedule（at/every/cron） */
  schedule?: string | CronSchedule;
  /** 投递配置 */
  delivery?: CronDelivery;
  /** 关联的 Agent ID，为空时使用默认 Agent */
  agentId?: string;
  /** 是否启用 */
  enabled?: boolean;
  /** 任务描述 */
  description?: string;
}

/** Cron 任务上次运行信息 */
export interface CronLastRun {
  /** 运行时间（ISO 格式） */
  time: string;
  /** 是否成功 */
  success: boolean;
  /** 错误信息 */
  error?: string;
  /** 运行耗时（毫秒） */
  duration?: number;
}

/** Cron 任务投递目标信息 */
export interface CronTarget {
  /** 渠道类型 */
  channelType: string;
  /** 渠道 ID */
  channelId: string;
  /** 渠道名称 */
  channelName: string;
  /** 接收者 */
  recipient?: string;
}

/** 转换后的前端友好 Cron 任务格式 */
export interface CronJob {
  /** 任务 ID */
  id: string;
  /** 任务名称 */
  name: string;
  /** 消息内容 */
  message: string;
  /** 调度配置 */
  schedule: CronSchedule;
  /** 投递配置 */
  delivery: CronDelivery;
  /** 投递目标信息 */
  target?: CronTarget;
  /** 关联的 Agent ID，为空时使用默认 Agent */
  agentId?: string;
  /** 是否启用 */
  enabled: boolean;
  /** 创建时间（ISO 格式） */
  createdAt: string;
  /** 更新时间（ISO 格式） */
  updatedAt: string;
  /** 上次运行信息 */
  lastRun?: CronLastRun;
  /** 下次运行时间（ISO 格式） */
  nextRun?: string;
}
