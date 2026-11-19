/**
 * Research 共享类型：策略、门禁、状态机与运行记录。
 * 全部为纯数据类型，不包含执行或持久化能力。
 */

/** 研究停止原因 */
export type ResearchStopReason =
  | 'disabled'
  | 'iteration-limit'
  | 'duration-limit'
  | 'network-denied'
  | 'source-denied'
  | 'command-denied'
  | 'tool-denied'
  | 'cancelled'
  | 'completed'
  | 'error';

/** Research 生效策略 */
export interface ResearchPolicy {
  /** 是否启用（默认关闭） */
  enabled: boolean;
  /** 是否仅本地执行（恒为 true） */
  localOnly: boolean;
  /** 最大迭代次数 */
  maxIterations: number;
  /** 最大运行时长（毫秒） */
  maxDurationMs: number;
  /** 允许执行的命令名白名单 */
  allowedCommands: readonly string[];
  /** 允许调用的工具名白名单 */
  allowedTools: readonly string[];
  /** 允许使用的具名来源白名单 */
  allowedSources: readonly string[];
}

/** Research 策略覆盖项 */
export interface ResearchPolicyOverrides {
  /** 是否启用 */
  enabled?: boolean;
  /** 最大迭代次数 */
  maxIterations?: number;
  /** 最大运行时长（毫秒） */
  maxDurationMs?: number;
  /** 命令白名单 */
  allowedCommands?: readonly string[];
  /** 工具白名单 */
  allowedTools?: readonly string[];
  /** 具名来源白名单 */
  allowedSources?: readonly string[];
}

/** 门禁判定结果 */
export interface ResearchGuardResult {
  /** 是否放行 */
  allowed: boolean;
  /** 拒绝或停止原因（放行时为 null） */
  reason: ResearchStopReason | null;
}

/** 预算判定输入 */
export interface ResearchBudgetInput {
  /** 生效策略 */
  policy: ResearchPolicy;
  /** 已完成迭代次数 */
  iteration: number;
  /** 已运行时长（毫秒） */
  elapsedMs: number;
}

/** 研究运行状态 */
export type ResearchStatus = 'idle' | 'running' | 'paused' | 'stopped' | 'completed';

/** 状态迁移触发器 */
export type ResearchTransitionTrigger =
  | 'start'
  | 'pause'
  | 'resume'
  | 'stop'
  | 'cancel'
  | 'complete'
  | 'reset';

/** 迁移失败原因 */
export type ResearchTransitionFailure = 'invalid-transition' | 'run-not-found';

/** 单次运行记录 */
export interface ResearchRunRecord {
  /** 运行标识 */
  runId: string;
  /** 运行命令 */
  command: string;
  /** 开始时间（毫秒时间戳） */
  startedAt: number;
  /** 结束时间（进行中为 null） */
  finishedAt: number | null;
  /** 退出码（未结束或未知为 null） */
  exitCode: number | null;
  /** 结束原因（进行中为 null） */
  stopReason: ResearchStopReason | null;
}

/** Research 运行状态快照 */
export interface ResearchState {
  /** 当前状态 */
  status: ResearchStatus;
  /** 已完成迭代次数 */
  iteration: number;
  /** 首次启动时间 */
  startedAt: number | null;
  /** 最近更新时间 */
  updatedAt: number | null;
  /** 结束原因 */
  stopReason: ResearchStopReason | null;
  /** 运行记录（按开始顺序） */
  runs: ResearchRunRecord[];
}

/** 状态迁移选项 */
export interface ResearchTransitionOptions {
  /** 当前时间（毫秒） */
  nowMs?: number;
  /** 停止原因 */
  reason?: ResearchStopReason;
}

/** 状态迁移结果 */
export interface ResearchTransitionResult {
  /** 是否成功 */
  ok: boolean;
  /** 迁移后的状态（失败时保持原状态） */
  state: ResearchState;
  /** 失败原因（成功时为 null） */
  error: ResearchTransitionFailure | null;
}

/** 开始运行记录输入 */
export interface BeginResearchRunInput {
  /** 运行标识 */
  runId: string;
  /** 运行命令 */
  command: string;
  /** 当前时间（毫秒） */
  nowMs?: number;
}

/** 结束运行记录输入 */
export interface FinishResearchRunInput {
  /** 运行标识 */
  runId: string;
  /** 当前时间（毫秒） */
  nowMs?: number;
  /** 退出码 */
  exitCode?: number | null;
  /** 结束原因 */
  stopReason?: ResearchStopReason;
}
