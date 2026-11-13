/**
 * taskStepsRuntime — TaskCreate 步骤图的运行期接线（派发与结算由外部注入）。
 *
 * 职责：校验并归一步骤图、解析自动并行配置、驱动调度器，把每一步作为独立子任务派发，
 * 等待其结算后按依赖推进；结果统一序列化为可回读文本。
 */

import { runTaskStepGraph } from './taskStepSchedulerCore';
import { normalizeTaskStepDefinitions, resolveTaskStepScheduleConfig } from './taskStepsCore';
import type {
  TaskAutoParallelInput,
  TaskStepInput,
  TaskStepState,
} from './taskStepsTypes';
import type { SubAgentTaskStatus } from './subAgentCore';

/** 派发单步的入参（toolCallId 为该步的派生调用 id） */
export interface TaskStepDispatchParams {
  /** 当前步骤 */
  step: TaskStepState;
  /** 派发用工具调用 id（父调用 id 加步骤 id 后缀） */
  toolCallId: string;
}

/** 派发结果：文本回执与可解析出的子任务 id */
export interface TaskStepDispatchResult {
  /** 派发工具返回文本 */
  text: string;
  /** 子任务 id（缺省时运行期从文本解析） */
  taskId?: string;
}

/** 步骤运行期依赖（由任务工具接线注入） */
export interface TaskStepRuntimeDeps {
  /** 派发单个步骤子任务 */
  dispatch: (params: TaskStepDispatchParams) => Promise<TaskStepDispatchResult>;
  /** 等待子任务结算（signal 中止时返回 undefined） */
  waitForSettlement: (
    taskId: string,
    signal?: AbortSignal,
  ) => Promise<SubAgentTaskStatus | undefined>;
  /** 取消仍在运行的子任务 */
  stop?: (taskId: string) => void;
}

/** 步骤图运行入参 */
export interface TaskStepRuntimeParams {
  /** 判官切分出的步骤定义 */
  steps: readonly TaskStepInput[];
  /** 父调用工具 id */
  toolCallId: string;
  /** 自动并行配置（缺省顺序执行） */
  autoParallel?: TaskAutoParallelInput;
  /** 外部取消信号 */
  signal?: AbortSignal;
  /** 运行期依赖 */
  deps: TaskStepRuntimeDeps;
}

/** 从派发文本解析子任务 id */
function parseTaskId(text: string): string | undefined {
  return /taskId=(ta-\d+)/.exec(text)?.[1];
}

/** 结算状态转失败原因 */
function settlementMessage(status: SubAgentTaskStatus | undefined): string {
  if (status === 'failed') {
    return '子任务失败';
  }
  if (status === 'stopped') {
    return '子任务已停止';
  }
  if (status === 'waiting_input') {
    return '子任务等待用户输入，步骤未完成';
  }
  return '子任务未结算';
}

/** 序列化步骤结果（保持任务图可回读） */
function renderResult(
  status: 'completed' | 'failed' | 'canceled' | 'timed-out',
  steps: readonly TaskStepState[],
): string {
  return JSON.stringify(
    {
      ok: status === 'completed',
      status,
      steps: steps.map((step) => ({
        id: step.id,
        status: step.status,
        dependsOn: step.dependsOn,
        ...(step.taskId ? { taskId: step.taskId } : {}),
        ...(step.error ? { error: step.error } : {}),
      })),
    },
    null,
    2,
  );
}

/** 执行步骤图：校验失败直接返回错误文本，否则按配置串行/并行推进 */
export async function runTaskSteps(params: TaskStepRuntimeParams): Promise<string> {
  const verdict = normalizeTaskStepDefinitions(params.steps);
  if (!verdict.ok) {
    return `error: ${verdict.message}`;
  }
  const config = resolveTaskStepScheduleConfig(params.autoParallel);
  const graph = verdict.graph;

  /** 单步执行体：派发 → 等待结算 → 取消时收尾 */
  const runStep = async ({
    step,
    signal,
  }: {
    step: TaskStepState;
    signal: AbortSignal;
  }): Promise<void> => {
    const dispatched = await params.deps.dispatch({
      step,
      toolCallId: `${params.toolCallId}#${step.id}`,
    });
    const taskId = dispatched.taskId ?? parseTaskId(dispatched.text);
    if (!taskId) {
      throw new Error(dispatched.text || '派发未返回 taskId');
    }
    step.taskId = taskId;
    if (signal.aborted) {
      params.deps.stop?.(taskId);
      throw new Error('步骤已取消');
    }
    const settlement = await params.deps.waitForSettlement(taskId, signal);
    if (signal.aborted) {
      params.deps.stop?.(taskId);
      throw new Error('步骤已取消');
    }
    if (settlement !== 'completed') {
      params.deps.stop?.(taskId);
      throw new Error(settlementMessage(settlement));
    }
  };

  const result = await runTaskStepGraph({
    graph,
    runStep,
    maxConcurrency: config.enabled ? config.maxConcurrency : 1,
    stepTimeoutMs: config.stepTimeoutMs,
    totalTimeoutMs: config.totalTimeoutMs,
    failurePolicy: config.failurePolicy,
    ...(params.signal ? { signal: params.signal } : {}),
  });
  return renderResult(result.status, result.steps);
}
