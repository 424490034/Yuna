/**
 * Research 执行共享类型：步骤、命令请求/结果、控制信号与执行结果。
 */

import type { ResearchStorageOptions } from './researchStorageTypes';
import type { ResearchPolicy, ResearchState, ResearchStopReason } from './researchTypes';

/** 默认单条命令超时（毫秒） */
export const DEFAULT_COMMAND_TIMEOUT_MS = 5_000;

/** 默认单流输出上限（字节） */
export const DEFAULT_MAX_OUTPUT_BYTES = 64 * 1024;

/** 单条命令超时硬上限（毫秒） */
export const HARD_COMMAND_TIMEOUT_MS = 10 * 60_000;

/** 单流输出硬上限（字节） */
export const HARD_MAX_OUTPUT_BYTES = 1024 * 1024;

/** 研究执行步骤 */
export interface ResearchExecutionStep {
  /** 命令名（受白名单约束） */
  command: string;
  /** 命令参数 */
  args?: readonly string[];
  /** 步骤说明 */
  label?: string;
}

/** 命令运行请求 */
export interface ResearchCommandRequest {
  /** 运行标识 */
  runId: string;
  /** 命令名 */
  command: string;
  /** 命令参数 */
  args: readonly string[];
  /** 工作目录 */
  cwd: string;
  /** 超时时间（毫秒） */
  timeoutMs: number;
  /** 单流输出上限（字节） */
  maxOutputBytes: number;
  /** 取消信号 */
  signal?: AbortSignal;
}

/** 命令运行结果 */
export interface ResearchCommandOutcome {
  /** 退出码（未知为 null） */
  exitCode: number | null;
  /** 标准输出（受上限截断） */
  stdout: string;
  /** 标准错误（受上限截断） */
  stderr: string;
  /** 是否超时 */
  timedOut: boolean;
  /** 输出是否被截断 */
  outputTruncated: boolean;
  /** 启动或运行错误 */
  error: string | null;
}

/** 命令运行器 */
export type ResearchCommandRunner = (request: ResearchCommandRequest) => Promise<ResearchCommandOutcome>;

/** 执行控制 */
export interface ResearchExecutionControl {
  /** 是否请求停止 */
  shouldStop?: () => boolean;
  /** 停止原因 */
  stopReason?: () => ResearchStopReason;
  /** 是否请求取消 */
  shouldCancel?: () => boolean;
  /** 是否处于暂停 */
  isPaused?: () => boolean;
  /** 暂停轮询间隔（毫秒） */
  pausePollMs?: number;
  /** 取消信号 */
  signal?: AbortSignal;
}

/** 单次运行结果 */
export interface ResearchRunOutcome {
  /** 运行标识 */
  runId: string;
  /** 展示用命令行 */
  command: string;
  /** 退出码 */
  exitCode: number | null;
  /** 结束原因 */
  stopReason: ResearchStopReason;
  /** 标准输出 */
  stdout: string;
  /** 标准错误 */
  stderr: string;
  /** 是否超时 */
  timedOut: boolean;
  /** 输出是否被截断 */
  outputTruncated: boolean;
  /** 运行错误 */
  error: string | null;
  /** 运行耗时（毫秒） */
  durationMs: number;
}

/** 研究执行选项 */
export interface ResearchExecutionOptions {
  /** 生效策略 */
  policy: ResearchPolicy;
  /** 工作目录 */
  cwd: string;
  /** 待执行步骤 */
  commands: readonly ResearchExecutionStep[];
  /** 命令运行器 */
  runner: ResearchCommandRunner;
  /** 状态存储选项 */
  storage?: ResearchStorageOptions;
  /** 初始状态 */
  initialState?: ResearchState;
  /** 单条命令超时（毫秒） */
  timeoutMs?: number;
  /** 单流输出上限（字节） */
  maxOutputBytes?: number;
  /** 失败后是否停止后续步骤 */
  stopOnFailure?: boolean;
  /** 执行控制 */
  control?: ResearchExecutionControl;
  /** 可注入时钟 */
  now?: () => number;
  /** 运行标识前缀 */
  runIdPrefix?: string;
}

/** 研究执行结果 */
export interface ResearchExecutionResult {
  /** 是否正常完成 */
  ok: boolean;
  /** 最终结束原因 */
  stopReason: ResearchStopReason;
  /** 最终状态 */
  state: ResearchState;
  /** 各次运行结果 */
  outcomes: ResearchRunOutcome[];
  /** 总耗时（毫秒） */
  elapsedMs: number;
  /** 被拒绝的命令行 */
  deniedCommand: string | null;
}
