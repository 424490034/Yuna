/**
 * taskStepSchedulerTypes — 步骤图调度器的执行契约（纯类型，无 IO）。
 */

import type { TaskStepFailurePolicy, TaskStepState } from './taskStepsTypes';

/** 单步执行体入参 */
export interface TaskStepRunParams {
  /** 当前步骤（运行期可回填 taskId） */
  step: TaskStepState;
  /** 中止信号：单步超时、整图超时、外部取消或 fail-fast 时触发 */
  signal: AbortSignal;
}

/** 调度入参 */
export interface TaskStepGraphRunParams {
  /** 已归一校验的步骤图 */
  graph: TaskStepState[];
  /** 单步执行体 */
  runStep: (params: TaskStepRunParams) => Promise<void>;
  /** 并发上限 */
  maxConcurrency?: number;
  /** 单步超时 */
  stepTimeoutMs?: number;
  /** 整图超时 */
  totalTimeoutMs?: number;
  /** 失败策略 */
  failurePolicy?: TaskStepFailurePolicy;
  /** 外部取消信号 */
  signal?: AbortSignal;
}

/** 调度结果 */
export interface TaskStepGraphRunResult {
  /** 整图结局 */
  status: 'completed' | 'failed' | 'canceled' | 'timed-out';
  /** 各步骤终态 */
  steps: TaskStepState[];
}
