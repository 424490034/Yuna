/**
 * schedulerTypes — 自主任务调度器类型定义
 *
 * 任务定义、运行记录与推送目标的持久化结构；纯类型模块，无运行时依赖。
 */

/** 支持的站点 id */
export type SchedulerSiteId = 'zhihu-hot' | 'bilibili-hot';

/** 热榜条目（日报输入） */
export interface HotListItem {
  /** 标题 */
  title: string;
  /** 原始链接 */
  url: string;
  /** 摘要 */
  excerpt: string;
  /** 热度描述 */
  heat: string;
}

/** 单站拉取结果 */
export interface SiteFetchResult {
  /** 站点 id */
  site: SchedulerSiteId;
  /** 是否成功 */
  ok: boolean;
  /** 条目列表 */
  items: HotListItem[];
  /** 失败原因 */
  error?: string;
}

/** 渠道推送目标 */
export interface SchedulerPushTarget {
  /** 渠道类型 */
  channelType: string;
  /** 渠道账号 */
  accountId: string;
  /** 外部会话 id */
  externalChatId: string;
}

/** 单次运行记录（仅保留最近若干条） */
export interface SchedulerRunRecord {
  /** 开始时间 */
  startedAt: number;
  /** 结束时间 */
  finishedAt: number | null;
  /** 运行状态 */
  status: 'completed' | 'failed';
  /** 失败原因 */
  error: string | null;
  /** 推送状态 */
  pushStatus: 'sent' | 'failed' | 'skipped' | 'none';
  /** 推送失败原因 */
  pushError: string | null;
  /** 日报正文摘要 */
  textPreview: string;
}

/** 自主任务定义 */
export interface SchedulerTask {
  /** 任务 id */
  id: string;
  /** 任务名称 */
  name: string;
  /** 是否启用 */
  enabled: boolean;
  /** 每日触发时刻（HH:mm，1-3 个） */
  times: string[];
  /** 站点列表 */
  sites: SchedulerSiteId[];
  /** 渠道推送目标（空表示仅写线程） */
  pushTarget: SchedulerPushTarget | null;
  /** 日报线程 id（首次执行时创建） */
  threadId: string | null;
  /** 上次运行时间戳 */
  lastRunAt: number | null;
  /** 上次运行的本地日期键 */
  lastDayKey: string | null;
  /** 当日已运行次数 */
  lastDayCount: number;
  /** 上次运行状态 */
  lastStatus: 'completed' | 'failed' | 'missed' | null;
  /** 上次失败原因 */
  lastError: string | null;
  /** 上次日报摘要 */
  lastResultText: string | null;
  /** 最近运行记录 */
  recentRuns: SchedulerRunRecord[];
  /** 创建时间 */
  createdAt: number;
  /** 更新时间 */
  updatedAt: number;
}

/** 任务列表视图（附加运行态与下次触发时间） */
export interface SchedulerTaskView extends SchedulerTask {
  /** 是否正在运行 */
  running: boolean;
  /** 下次触发时间戳 */
  nextRunAt: number | null;
}

/** 推送目标选项（设置页下拉） */
export interface SchedulerPushTargetOption {
  /** 渠道类型 */
  channelType: string;
  /** 渠道账号 */
  accountId: string;
  /** 外部会话 id */
  externalChatId: string;
  /** 会话类型 */
  chatKind: string;
  /** 展示文案 */
  label: string;
}

/** 任务保存入参 */
export interface SchedulerTaskSaveInput {
  /** 任务 id（空表示新建） */
  id?: string;
  /** 任务名称 */
  name: string;
  /** 是否启用 */
  enabled?: boolean;
  /** 每日触发时刻 */
  times: string[];
  /** 站点列表 */
  sites: SchedulerSiteId[];
  /** 推送目标 */
  pushTarget?: SchedulerPushTarget | null;
}
