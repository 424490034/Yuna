/**
 * taskStepsRuntime — TaskCreate 步骤图的运行期接线（派发与结算由外部注入）。
 *
 * 职责：校验并归一步骤图、解析自动并行配置、驱动调度器，把每一步作为独立子任务派发，
 * 等待其结算后按依赖推进；结果统一序列化为可回读文本。
 */

import { runTaskStepGraph } from './taskStepSchedulerCore';
import {
  normalizeTaskStepDefinitions,
  resolveTaskStepScheduleConfig,
  topologicalOrder,
} from './taskStepsCore';
import {
  resolveTaskStepResumePlan,
  type TaskStepProgressSnapshot,
} from './taskStepResumeCore';
import {
  buildTaskStepFailureReport,
  buildTaskStepProgressReport,
  claimTaskStepReport,
  type TaskStepReport,
} from './taskStepReportCore';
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
  /** 读取某步交付物（子任务最终报告；缺省不记录交付物） */
  readDeliverable?: (taskId: string) => string | undefined;
  /** 投递步骤报告给直接 spawner（进度/失败；投递失败不影响调度） */
  reportStep?: (report: TaskStepReport) => void;
  /** 记录步骤发送进度（断点续跑数据源；投递失败不影响调度） */
  recordProgress?: (progress: {
    /** 全部步骤 prompt（图序） */
    prompts: readonly string[];
    /** 已发送步骤数 */
    sent: number;
    /** 已发送步骤 id */
    sentStepIds: readonly string[];
  }) => void;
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
  /** 历史步骤进度（中断恢复时注入；缺省为新运行） */
  progress?: TaskStepProgressSnapshot;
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

/** 错误转可读文本 */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * 序列化步骤结果（保持任务图可回读）
 * 兼容既有 {ok,status,steps} 形状，仅新增 finalStepId/result 与步骤 deliverable 字段。
 */
function renderResult(
  status: 'completed' | 'failed' | 'canceled' | 'timed-out',
  steps: readonly TaskStepState[],
  finalStepId: string | undefined,
): string {
  /** 最后一步交付物（完成时作为整次运行结果） */
  const finalStep = steps.find((step) => step.id === finalStepId);
  /** 最终结果正文 */
  const finalResult =
    finalStep?.status === 'completed' ? finalStep.deliverable?.trim() : undefined;
  return JSON.stringify(
    {
      ok: status === 'completed',
      status,
      ...(finalStepId ? { finalStepId } : {}),
      ...(finalResult ? { result: finalResult } : {}),
      steps: steps.map((step) => ({
        id: step.id,
        status: step.status,
        dependsOn: step.dependsOn,
        ...(step.taskId ? { taskId: step.taskId } : {}),
        ...(step.deliverable ? { deliverable: step.deliverable } : {}),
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
  // info 最后一步的交付物作为整次运行结果，不再重复作为进度报告
  const finalStepId = topologicalOrder(graph).at(-1) ?? graph[graph.length - 1]?.id;
  // info 步骤位置索引与报告去重集合（同一步骤执行只投递一次）
  const stepIndexById = new Map(graph.map((step, index) => [step.id, index]));
  const reportedStepIds = new Set<string>();
  // info 断点续跑：历史进度匹配当前图时，已发送步骤不再重放
  const prompts = graph.map((step) => step.prompt);
  const resume = resolveTaskStepResumePlan(params.progress, graph);
  const sentStepIds = new Set<string>(resume.resumedStepIds);
  for (const step of graph) {
    if (sentStepIds.has(step.id)) {
      step.status = 'completed';
    }
  }
  // info 新运行先落一条空进度（prompts 全量 + sent=0）；恢复运行沿用历史记录不覆盖
  if (!resume.matched) {
    params.deps.recordProgress?.({ prompts, sent: 0, sentStepIds: [] });
  }

  /** 记录一次发送进度（断点续跑以已发送步骤为断点） */
  const recordSent = (stepId: string): void => {
    sentStepIds.add(stepId);
    params.deps.recordProgress?.({
      prompts,
      sent: sentStepIds.size,
      sentStepIds: graph
        .filter((step) => sentStepIds.has(step.id))
        .map((step) => step.id),
    });
  };

  /** 投递一次步骤报告（去重 + 投递异常不阻断调度） */
  const reportOnce = (report: TaskStepReport): void => {
    if (!claimTaskStepReport(reportedStepIds, report.stepId)) {
      return;
    }
    try {
      params.deps.reportStep?.(report);
    } catch {
      // info 投递失败只丢失进度提示，不改变步骤结算语义
    }
  };

  /** 单步执行体：派发 → 等待结算 → 投递报告 → 取消时收尾 */
  const runStep = async ({
    step,
    signal,
    heartbeat,
  }: {
    step: TaskStepState;
    signal: AbortSignal;
    heartbeat: () => void;
  }): Promise<void> => {
    /** 步骤位置索引（用于报告文案） */
    const index = stepIndexById.get(step.id) ?? 0;
    try {
      // info 发送前落盘断点：中断后该步视为已发送，不再重放
      recordSent(step.id);
      const dispatched = await params.deps.dispatch({
        step,
        toolCallId: `${params.toolCallId}#${step.id}`,
      });
      const taskId = dispatched.taskId ?? parseTaskId(dispatched.text);
      if (!taskId) {
        throw new Error(dispatched.text || '派发未返回 taskId');
      }
      step.taskId = taskId;
      // info 派发成功即上报心跳：调度器按最近心跳判定步骤存活
      heartbeat();
      if (signal.aborted) {
        params.deps.stop?.(taskId);
        throw new Error('步骤已取消');
      }
      const settlement = await params.deps.waitForSettlement(taskId, signal);
      // info 结算返回即上报心跳，避免等待结束后被误判为心跳超时
      heartbeat();
      if (signal.aborted) {
        params.deps.stop?.(taskId);
        throw new Error('步骤已取消');
      }
      if (settlement !== 'completed') {
        params.deps.stop?.(taskId);
        throw new Error(settlementMessage(settlement));
      }
      // info 交付物回填：优先读取子任务最终报告，空交付物仍投递占位进度
      const deliverable = params.deps.readDeliverable?.(taskId)?.trim();
      step.deliverable = deliverable || undefined;
      if (step.id !== finalStepId) {
        reportOnce(
          buildTaskStepProgressReport({
            stepId: step.id,
            index,
            total: graph.length,
            ...(deliverable ? { deliverable } : {}),
          }),
        );
      }
    } catch (error) {
      // info 取消不伪造失败报告；真实失败/受阻把原因投递给 spawner
      if (!signal.aborted) {
        reportOnce(
          buildTaskStepFailureReport({
            stepId: step.id,
            index,
            total: graph.length,
            reason: messageOf(error),
          }),
        );
      }
      throw error;
    }
  };

  const result = await runTaskStepGraph({
    graph,
    runStep,
    maxConcurrency: config.enabled ? config.maxConcurrency : 1,
    stepTimeoutMs: config.stepTimeoutMs,
    totalTimeoutMs: config.totalTimeoutMs,
    heartbeatTimeoutMs: config.heartbeatTimeoutMs,
    failurePolicy: config.failurePolicy,
    ...(params.signal ? { signal: params.signal } : {}),
  });
  return renderResult(result.status, result.steps, finalStepId);
}
