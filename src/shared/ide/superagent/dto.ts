// info Super-agent 视图 DTO 契约：视图层纯函数产出、前端渲染，不含业务规则
// info 与后端 Store 读查询同源，字段覆盖六页全部展示需求

import type {
  AcceptMode,
  HealthState,
  SettingsGroup,
  SettingsOrigin,
  WatchdogLevel,
} from './constants';

/** 阶段名（工单四大态） */
export type TicketStageName = 'person' | 'working' | 'idle' | 'ended';

/** person 阶段的子动作 */
export type PersonAction = 'delivery' | 'answer' | 'review' | 'blocked' | 'failed';

/** 报告状态 */
export type ReportState = 'progress' | 'waiting' | 'ready' | 'blocked' | 'failed' | 'dropped';

/** 决定类型 */
export type DecisionKind = 'accept' | 'ignore' | 'stop' | 'unavailable';

/** 工单结束去向 */
export type TicketOutcome = 'completed' | 'merged' | 'closed' | 'dropped' | 'stopped';

/**
 * 授权依据事实（有序，供界面按阅读顺序渲染为一行）。
 * 顺序：sender → 触发方式 → 准入依据 → 模式 → 规则。
 */
export interface BasisFactDto {
  /** 事实名（sender / addressed / admission / mode / rules 等） */
  name: string;
  /** 事实值（可选） */
  value?: string;
}

/** 工单行（列表展示，Overview 与 Execution 共用） */
export interface TicketRowDto {
  /** 工单 id */
  id: string;
  /** 标题 */
  title: string;
  /** 阶段名 */
  stage: TicketStageName;
  /** 阶段子动作（person 子阶段或 working/queued） */
  action?: PersonAction | 'queued';
  /** 订阅的 Thread（含上下文标记） */
  threads: Array<{ key: string; label: string; context: boolean }>;
  /** 未投递 Input 数 */
  undelivered: number;
  /** 最近更新时间 */
  updatedAt: string;
  /** 执行器会话 id（可打开会话时存在） */
  sessionId?: string;
  /** 当前可执行动作（由后端按阶段算） */
  actions: { retry?: true; stop?: true };
  /** 仅 person 阶段：回原会话回复的链接 */
  reply?: { url: string; source: string };
  /** 备注（如「保持槽位」「交回理由」） */
  note?: { text: string; error?: boolean };
}

/** 问题种类（十种，每项对应明确动作） */
export type ProblemKind =
  | 'setup'
  | 'no-source'
  | 'no-allowed'
  | 'source-error'
  | 'executor-paused'
  | 'runtime-error'
  | 'eval-overdue'
  | 'eval-unavailable'
  | 'outgoing';

/** 问题项（各 kind 专属字段以可选形式承载） */
export interface ProblemDto {
  /** 问题种类 */
  kind: ProblemKind;
  /** 关联记录 id（problem / decision / trigger） */
  refId?: string;
  /** 关联来源 id */
  sourceId?: string;
  /** 关联 Thread 键 */
  threadKey?: string;
  /** 详情文本（原始错误） */
  detail?: string;
  /** 可读标题 */
  title?: string;
}

/** 24 小时漏斗计数 */
export interface FlowDto {
  /** 收到 */
  received: number;
  /** 被过滤 */
  filtered: number;
  /** 进入领域 */
  triggers: number;
  /** 已判定 */
  judged: number;
  /** 接单 */
  accepted: number;
  /** 评估中 */
  evaluating: number;
  /** 丢弃消息 */
  dropped: number;
}

/** 执行器负载 */
export interface ExecutorLoadDto {
  /** 执行中 */
  running: number;
  /** 上限 */
  maxWorkers: number;
  /** 排队 */
  queued: number;
  /** 空闲槽 */
  idle: number;
}

/** Overview 页 DTO */
export interface OverviewDto {
  /** 问题清单（十种 kind） */
  problems: ProblemDto[];
  /** 需要人行动的工单 */
  person: TicketRowDto[];
  /** 执行器负载 */
  executor: ExecutorLoadDto;
  /** 24 小时漏斗 */
  flow: FlowDto;
  /** 当前政策版本 */
  policyVersion: string;
}

/** Input 项（投递到工单的上下文） */
export interface InputDto {
  /** 输入 id */
  id: string;
  /** 是否由人撰写 */
  human: boolean;
  /** 时间 */
  at: string;
  /** 内容预览 */
  preview: string;
  /** 交回提示（被交回过时存在） */
  handedBack?: { reason: string };
}

/** 派工记录 */
export interface AssignmentDto {
  /** 派工 id */
  id: string;
  /** 状态（pending / running / ended） */
  state: 'pending' | 'running' | 'ended';
  /** 时间 */
  at: string;
  /** 报告 */
  report?: { state: ReportState; at: string; text?: string };
}

/** 工单详情（Execution 页详情区） */
export interface TicketDetailDto extends TicketRowDto {
  /** 发起触发 */
  origin: { triggerId: string; preview: string; actor: string };
  /** 决定 */
  decision: { kind: DecisionKind; reason: string };
  /** 授权 */
  mandate: {
    scope: string;
    strength: 'explicit' | 'inferred';
    basisFacts: BasisFactDto[];
    policyVersion: string;
  };
  /** 输入 */
  inputs: InputDto[];
  /** 派工历史 */
  assignments: AssignmentDto[];
  /** 结束记录 */
  ended?: { at: string; by: string; reason: string; outcome: TicketOutcome };
}

/** Thread 行 */
export interface ThreadRowDto {
  /** Thread 键 */
  key: string;
  /** 标签 */
  label: string;
  /** 触达的工单 */
  tickets: Array<{ id: string; title: string; state: 'open' | 'ended' }>;
  /** 轮询错误 */
  pollError?: string;
  /** 最近时间 */
  lastAt: string;
  /** 状态：活跃 / 休眠 / 有错误 */
  state: 'active' | 'dormant' | 'error';
}

/** Trigger 行（含去向） */
export interface TriggerRowDto {
  /** 触发 id */
  id: string;
  /** 发送者 */
  actor: string;
  /** 是否由人发送 */
  human: boolean;
  /** 内容预览 */
  preview: string;
  /** 时间 */
  at: string;
  /** 去向 */
  disposition: {
    /** 扇出到的工单 id */
    fanout: string[];
    /** 被过滤原因码 */
    filtered?: { code: string };
    /** 上下文跟随的工单 id */
    context?: string[];
  };
  /** 交回理由 */
  handback?: { reason: string };
}

/** Thread 详情 */
export interface ThreadDetailDto extends ThreadRowDto {
  /** Trigger 列表（最新优先） */
  triggers: TriggerRowDto[];
  /** 相关决定 */
  decisions: Array<{ id: string; kind: DecisionKind; reason: string; at: string }>;
}

/** Thread 列表 */
export interface ThreadListDto {
  /** 当前页 */
  items: ThreadRowDto[];
  /** 下一页偏移 */
  nextOffset?: number;
}

/** 决定行 */
export interface DecisionRowDto {
  /** 决定 id */
  id: string;
  /** 类型 */
  kind: DecisionKind;
  /** 理由文本 */
  reason: string;
  /** 逐规则判定 */
  rules: Array<{ id: string; name: string; matched: boolean }>;
  /** Thread 键 */
  threadKey: string;
  /** 时间 */
  at: string;
  /** 是否可忽略（仅 unavailable） */
  dismissible?: true;
  /** 审计（方向与证据） */
  audit?: { direction?: string; evidence?: string };
}

/** 决定列表 */
export interface DecisionListDto {
  /** 当前页 */
  items: DecisionRowDto[];
  /** 下一页偏移 */
  nextOffset?: number;
}

/** 工单列表 */
export interface TicketListDto {
  /** 当前页 */
  items: TicketRowDto[];
  /** 下一页偏移 */
  nextOffset?: number;
}

/** 来源事实 */
export interface SourceFactDto {
  /** 标签 */
  label: string;
  /** 值 */
  value: string;
}

/** 来源字段（驱动表单） */
export interface SourceFieldDto {
  /** 字段键 */
  key: string;
  /** 字段类型 */
  type: 'text' | 'select' | 'switch' | 'rows';
  /** 当前值 */
  value: unknown;
  /** 可选项（select 时） */
  options?: string[];
}

/** 来源 DTO */
export interface SourceDto {
  /** 来源 id */
  id: string;
  /** 种类 */
  kind: string;
  /** 标题 */
  title: string;
  /** 是否启用 */
  enabled: boolean;
  /** 健康 */
  health: { state: HealthState; detail?: string };
  /** 已验证事实 */
  facts: SourceFactDto[];
  /** 配置字段 */
  fields: SourceFieldDto[];
  /** 非零计数（24 小时窗口） */
  counts?: { received: number; filtered: number; delivered: number; dropped: number };
}

/** 设置字段 */
export interface SettingsFieldDto {
  /** 字段键 */
  key: string;
  /** 类型 */
  type: 'text' | 'number' | 'select' | 'switch' | 'rows' | 'rules';
  /** 当前值 */
  value: unknown;
  /** 可选项（select 时） */
  options?: string[];
  /** 是否只有面板可改（高危） */
  panelOnly?: boolean;
}

/** 设置分组 */
export interface SettingsGroupDto {
  /** 分组 */
  group: SettingsGroup;
  /** 字段 */
  fields: SettingsFieldDto[];
  /** 保存历史（最新在前） */
  history: Array<{
    revision: number;
    at: string;
    origin: SettingsOrigin;
    changes: string[];
  }>;
}

/** Settings 页 DTO */
export interface SettingsDto {
  /** 当前修订号（乐观锁基准） */
  revision: number;
  /** 各分组 */
  groups: SettingsGroupDto[];
  /** 接受模式 */
  acceptMode: AcceptMode;
  /** 政策版本 */
  policyVersion: string;
}

/** 模型目录项 */
export interface ModelCatalogItemDto {
  /** 模型 id */
  id: string;
  /** 展示名 */
  label: string;
  /** 上下文窗口 */
  contextWindow: number;
}

/** 模型目录 */
export interface ModelCatalogDto {
  /** 可用模型 */
  items: ModelCatalogItemDto[];
}

/** 提示词版本 */
export interface PromptRevisionDto {
  /** 修订号 */
  revision: number;
  /** 时间 */
  at: string;
  /** 来源 */
  origin: SettingsOrigin;
  /** 变更摘要 */
  summary: string;
}

/** 提示词 DTO */
export interface PromptsDto {
  /** 当前修订 */
  revision: number;
  /** 当前配置 */
  config: PromptConfigDto;
  /** 历史版本 */
  history: PromptRevisionDto[];
}

/** 提示词配置 */
export interface PromptConfigDto {
  /** 团队段落 */
  sections: Record<string, string>;
  /** 内置段覆盖 */
  overrides: Record<string, { text: string; base: string }>;
  /** 启用技能 */
  skills: string[];
}

/** 引擎事件种类（对话视图增量驱动源；与主进程事件总线 kind 一致） */
export type EngineEventKind =
  | 'trigger-received'
  | 'ticket-created'
  | 'ticket-updated'
  | 'ticket-ended'
  | 'decision-recorded'
  | 'source-health'
  | 'runtime-error';

/** 引擎事件 */
export interface EngineEventDto {
  /** 单调递增序号（轮询游标） */
  seq: number;
  /** 事件种类 */
  kind: EngineEventKind;
  /** 事件主体（triggerId / ticketId / 决定 id / 健康项名） */
  subject: string;
  /** 结构化载荷（kind 决定形状） */
  payload: Record<string, unknown>;
  /** 时刻（毫秒） */
  at: number;
}

/** 引擎事件批量（游标式增量） */
export interface EngineEventsDto {
  /** 读完后总线最新游标（下一轮 after 用） */
  seq: number;
  /** 本次增量事件（按 seq 升序） */
  events: EngineEventDto[];
}

/** 会话绑定（逻辑键 → 真实会话线程） */
export interface SessionBindingDto {
  /** 逻辑线程键 */
  logicalKey: string;
  /** 真实会话线程 id（该会话尚未派发过轮次时缺省） */
  threadId?: string;
  /** 关联工单 id（orchestrator 绑定无此字段） */
  ticketId?: string;
  /** 关联工单标题 */
  ticketTitle?: string;
  /** 工单工作目录 */
  directory?: string;
}

/** 会话绑定清单 */
export interface SessionsDto {
  /** 调度助理（Main Session）会话 */
  orchestrator: SessionBindingDto;
  /** 工单 worker 会话（开启工单，按创建时间升序） */
  workers: SessionBindingDto[];
}

/** 全局状态摘要（顶栏/侧栏用） */
export interface StateDto {
  /** 处理是否暂停 */
  paused: boolean;
  /** 是否需要人行动的工单数 */
  personCount: number;
  /** 问题数 */
  problemCount: number;
  /** 执行器负载 */
  executor: ExecutorLoadDto;
  /** 来源健康摘要 */
  sources: Array<{ id: string; title: string; state: HealthState }>;
  /** 值守状态 */
  watchdog: { state: HealthState; lastCheckAt: string; quiet: boolean; level: WatchdogLevel };
  /** 本次运行实例标识：变化说明宿主已重启，界面据此重拉全部数据 */
  masterId: string;
  /** 累计重启次数（同一状态目录内递增） */
  restarts: number;
}
