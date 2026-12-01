// info Super-agent 共用枚举与常量契约：前后端同源，冻结后变更须走契约流程

/** 工单筛选值（Execution 页 Pills） */
export const TICKET_FILTERS = ['open', 'person', 'working', 'idle', 'ended'] as const;

/** 工单筛选值类型 */
export type TicketFilter = (typeof TICKET_FILTERS)[number];

/** Thread 筛选值（Trigger 页 Pills） */
export const THREAD_FILTERS = ['subscribed', 'evaluating', 'recent', 'all'] as const;

/** Thread 筛选值类型 */
export type ThreadFilter = (typeof THREAD_FILTERS)[number];

/** 评估决定类型全集（Eval 页 Pills） */
export const DECISION_KINDS = ['accept', 'ignore', 'stop', 'unavailable'] as const;

/** 设置分组（Settings 页子导航） */
export const SETTINGS_GROUPS = ['source', 'eval', 'execution', 'prompts', 'deployment'] as const;

/** 设置分组类型 */
export type SettingsGroup = (typeof SETTINGS_GROUPS)[number];

/** 阶段标签键：person/子动作、working/queued、idle、ended */
export type StageKey =
  | 'person/delivery'
  | 'person/answer'
  | 'person/review'
  | 'person/blocked'
  | 'person/failed'
  | 'working/queued'
  | 'working'
  | 'idle'
  | 'ended';

/** 阶段 → 面板标签（与设计文档阶段表一致，人不看内部状态码） */
export const STAGE_LABELS: Record<StageKey, string> = {
  'person/delivery': 'Input undelivered',
  'person/answer': 'Awaiting answer',
  'person/review': 'Awaiting review',
  'person/blocked': 'Blocked',
  'person/failed': 'Failed',
  'working/queued': 'Queued',
  working: 'Working',
  idle: 'Waiting for a Trigger',
  ended: 'Ended',
};

/** 阶段标签的中文展示（界面文案） */
export const STAGE_LABELS_ZH: Record<StageKey, string> = {
  'person/delivery': '未投递',
  'person/answer': '等待回答',
  'person/review': '等待审阅',
  'person/blocked': '受阻',
  'person/failed': '失败',
  'working/queued': '排队中',
  working: '进行中',
  idle: '等待触发',
  ended: '已结束',
};

/** 接受模式三档（Eval 设置） */
export const ACCEPT_MODES = ['off', 'observe', 'auto'] as const;

/** 接受模式类型 */
export type AcceptMode = (typeof ACCEPT_MODES)[number];

/** 准入表单元格键（四行，未寻址永不可 explicit） */
export const ADMISSION_CELLS = [
  'listedAddressed',
  'listedUnaddressed',
  'unlistedAddressed',
  'unlistedUnassigned',
  'ciResult',
] as const;

/** 准入表单元格可选值 */
export const ADMISSION_OPTIONS = {
  listedAddressed: ['explicit', 'inferred', 'ignore'],
  listedUnaddressed: ['inferred', 'ignore'],
  unlistedAddressed: ['explicit', 'inferred', 'ignore'],
  unlistedUnassigned: ['inferred', 'ignore'],
  ciResult: ['inferred', 'ignore'],
} as const;

/** 准入表缺省值（与设计文档默认一致） */
export const ADMISSION_DEFAULTS = {
  listedAddressed: 'explicit',
  listedUnaddressed: 'inferred',
  unlistedAddressed: 'ignore',
  unlistedUnassigned: 'ignore',
  ciResult: 'ignore',
} as const;

/** 设置保存来源：面板 / 工具 / 策略同步 / 值守（四分） */
export const SETTINGS_ORIGINS = ['panel', 'tool', 'sync', 'watchdog'] as const;

/** 设置保存来源类型 */
export type SettingsOrigin = (typeof SETTINGS_ORIGINS)[number];

/** 健康项状态 */
export const HEALTH_STATES = ['ready', 'error', 'starting'] as const;

/** 健康项状态类型 */
export type HealthState = (typeof HEALTH_STATES)[number];

/** Watchdog 介入级别（L1 观察 / L2 软介入 / L3 硬介入 / L4 改配置） */
export const WATCHDOG_LEVELS = ['L1', 'L2', 'L3', 'L4'] as const;

/** Watchdog 介入级别类型 */
export type WatchdogLevel = (typeof WATCHDOG_LEVELS)[number];

/** 分页查询参数 */
export interface PagedQuery {
  /** 偏移量 */
  offset?: number;
  /** 每页条数 */
  limit?: number;
}
