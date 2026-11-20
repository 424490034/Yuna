/**
 * taskStepsTypes — 任务步骤图的数据模型与默认配置（纯类型，无 IO）。
 *
 * 步骤图描述一次 TaskCreate 内的显式 DAG：节点携带指令、依赖与运行状态，
 * 调度配置决定并发上限、超时与失败策略。
 */

/** 单次调用允许的最大步骤数（防提示词与调度规模膨胀） */
export const MAX_TASK_STEPS = 16;

/** 步骤状态（终态：completed/failed/skipped/canceled） */
export type TaskStepStatus =
  | 'pending'
  | 'running'
  | 'completed'
  | 'failed'
  | 'skipped'
  | 'canceled';

/** 失败策略：fail-fast 立即取消其余步骤；continue 保留独立分支继续 */
export type TaskStepFailurePolicy = 'fail-fast' | 'continue';

/** 自动并行配置（传入对象即视为启用，除非显式 enabled:false） */
export interface TaskAutoParallelConfig {
  /** 是否启用自动并行（缺省启用） */
  enabled?: boolean;
  /** 并发上限 */
  maxConcurrency?: number;
  /** 单步超时 */
  stepTimeoutMs?: number;
  /** 整图超时 */
  totalTimeoutMs?: number;
  /** 步骤心跳超时（缺省 0=不启用；需执行体主动上报心跳） */
  heartbeatTimeoutMs?: number;
  /** 失败策略 */
  failurePolicy?: TaskStepFailurePolicy;
}

/** 工具入参中的自动并行取值 */
export type TaskAutoParallelInput = boolean | TaskAutoParallelConfig;

/** 单个步骤定义（判官切分产物） */
export interface TaskStepInput {
  /** 步骤 id（缺省自动补 step-<序号>） */
  id?: string;
  /** 步骤指令 */
  prompt: string;
  /** 前置步骤 id 列表 */
  dependsOn?: readonly string[];
  /** 步骤级上下文 */
  context?: string;
  /** 委派子代理类型 */
  subagentType?: string;
  /** 按调用模型（原始值，交由派发前校验） */
  model?: unknown;
  /** 按任务隔离（原始值，交由派发前校验） */
  isolated?: unknown;
}

/** 归一后的步骤节点 */
export interface TaskStepState {
  /** 步骤 id */
  id: string;
  /** 步骤指令 */
  prompt: string;
  /** 前置步骤 id */
  dependsOn: string[];
  /** 当前状态 */
  status: TaskStepStatus;
  /** 步骤级上下文 */
  context?: string;
  /** 委派子代理类型 */
  subagentType?: string;
  /** 按调用模型 */
  model?: unknown;
  /** 按任务隔离 */
  isolated?: unknown;
  /** 派发成功后的子任务 id（运行期回填） */
  taskId?: string;
  /** 该步交付物（子任务最终报告；运行期回填） */
  deliverable?: string;
  /** 失败或跳过原因 */
  error?: string;
}

/** 图校验结果 */
export type TaskStepGraphVerdict =
  | { ok: true; graph: TaskStepState[] }
  | { ok: false; message: string };

/** 解析后的调度配置 */
export interface ResolvedTaskStepScheduleConfig {
  /** 是否启用自动并行 */
  enabled: boolean;
  /** 并发上限 */
  maxConcurrency: number;
  /** 单步超时 */
  stepTimeoutMs: number;
  /** 整图超时 */
  totalTimeoutMs: number;
  /** 步骤心跳超时（0=不启用） */
  heartbeatTimeoutMs: number;
  /** 失败策略 */
  failurePolicy: TaskStepFailurePolicy;
}

/** 默认最大并发 */
export const TASK_STEP_DEFAULT_CONCURRENCY = 4;

/** 并发上限（防一次性铺开过多子代理） */
export const TASK_STEP_MAX_CONCURRENCY = 8;

/** 单步默认超时（10 分钟） */
export const TASK_STEP_DEFAULT_STEP_TIMEOUT_MS = 10 * 60 * 1000;

/** 整图默认超时（30 分钟） */
export const TASK_STEP_DEFAULT_TOTAL_TIMEOUT_MS = 30 * 60 * 1000;

/** 步骤心跳默认超时（0=不启用；仅执行体支持心跳时开启） */
export const TASK_STEP_DEFAULT_HEARTBEAT_TIMEOUT_MS = 0;

/** 终态集合 */
const TERMINAL_STATUSES: readonly TaskStepStatus[] = [
  'completed',
  'failed',
  'skipped',
  'canceled',
];

/** 判断步骤是否已到终态 */
export function isTerminalTaskStepStatus(status: TaskStepStatus): boolean {
  return TERMINAL_STATUSES.includes(status);
}
