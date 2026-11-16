/**
 * taskStepsCore — TaskCreate 显式步骤图纯核心（无 IO）。
 *
 * 把判官切分出的步骤归一为显式 DAG：校验 id 与依赖、拒绝环、给出稳定拓扑序，
 * 并以状态机描述 pending → running → completed/failed/skipped/canceled。
 * 失败沿依赖链传播：任一前置失败，其全部后继标记 skipped。
 */

import {
  MAX_TASK_STEPS,
  TASK_STEP_DEFAULT_CONCURRENCY,
  TASK_STEP_DEFAULT_HEARTBEAT_TIMEOUT_MS,
  TASK_STEP_DEFAULT_STEP_TIMEOUT_MS,
  TASK_STEP_DEFAULT_TOTAL_TIMEOUT_MS,
  TASK_STEP_MAX_CONCURRENCY,
  type ResolvedTaskStepScheduleConfig,
  type TaskAutoParallelInput,
  type TaskStepGraphVerdict,
  type TaskStepInput,
  type TaskStepState,
} from './taskStepsTypes';
import { topologicalOrder } from './taskStepGraphCore';

export {
  MAX_TASK_STEPS,
  TASK_STEP_DEFAULT_CONCURRENCY,
  TASK_STEP_DEFAULT_HEARTBEAT_TIMEOUT_MS,
  TASK_STEP_DEFAULT_STEP_TIMEOUT_MS,
  TASK_STEP_DEFAULT_TOTAL_TIMEOUT_MS,
  TASK_STEP_MAX_CONCURRENCY,
  isTerminalTaskStepStatus,
} from './taskStepsTypes';
export {
  blockedTaskSteps,
  isTaskStepGraphSettled,
  propagateTaskStepFailure,
  readyTaskSteps,
  topologicalOrder,
} from './taskStepGraphCore';
export type {
  ResolvedTaskStepScheduleConfig,
  TaskAutoParallelConfig,
  TaskAutoParallelInput,
  TaskStepFailurePolicy,
  TaskStepGraphVerdict,
  TaskStepInput,
  TaskStepState,
  TaskStepStatus,
} from './taskStepsTypes';

/** 数值钳制为整数（缺省回落默认值） */
export function clampInteger(
  value: number | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, Math.floor(value)));
}

/** 归一自动并行配置：未传或 false 关闭，true/对象启用 */
export function resolveTaskStepScheduleConfig(
  input?: TaskAutoParallelInput,
): ResolvedTaskStepScheduleConfig {
  const defaults: ResolvedTaskStepScheduleConfig = {
    enabled: false,
    maxConcurrency: TASK_STEP_DEFAULT_CONCURRENCY,
    stepTimeoutMs: TASK_STEP_DEFAULT_STEP_TIMEOUT_MS,
    totalTimeoutMs: TASK_STEP_DEFAULT_TOTAL_TIMEOUT_MS,
    heartbeatTimeoutMs: TASK_STEP_DEFAULT_HEARTBEAT_TIMEOUT_MS,
    failurePolicy: 'fail-fast',
  };
  if (input === undefined || input === false) {
    return defaults;
  }
  if (input === true) {
    return { ...defaults, enabled: true };
  }
  return {
    enabled: input.enabled !== false,
    maxConcurrency: clampInteger(
      input.maxConcurrency,
      TASK_STEP_DEFAULT_CONCURRENCY,
      1,
      TASK_STEP_MAX_CONCURRENCY,
    ),
    stepTimeoutMs: clampInteger(
      input.stepTimeoutMs,
      TASK_STEP_DEFAULT_STEP_TIMEOUT_MS,
      1,
      Number.MAX_SAFE_INTEGER,
    ),
    totalTimeoutMs: clampInteger(
      input.totalTimeoutMs,
      TASK_STEP_DEFAULT_TOTAL_TIMEOUT_MS,
      1,
      Number.MAX_SAFE_INTEGER,
    ),
    heartbeatTimeoutMs: clampInteger(
      input.heartbeatTimeoutMs,
      TASK_STEP_DEFAULT_HEARTBEAT_TIMEOUT_MS,
      0,
      Number.MAX_SAFE_INTEGER,
    ),
    failurePolicy: input.failurePolicy === 'continue' ? 'continue' : 'fail-fast',
  };
}

/** 归一并校验步骤定义：id、prompt、依赖引用与环 */
export function normalizeTaskStepDefinitions(
  steps: readonly TaskStepInput[],
): TaskStepGraphVerdict {
  if (!Array.isArray(steps) || steps.length === 0) {
    return { ok: false, message: 'steps 至少需要一个步骤' };
  }
  if (steps.length > MAX_TASK_STEPS) {
    return { ok: false, message: `steps 最多支持 ${MAX_TASK_STEPS} 个步骤` };
  }
  const graph: TaskStepState[] = [];
  const ids = new Set<string>();
  for (const [index, step] of steps.entries()) {
    const id = typeof step.id === 'string' && step.id.trim() ? step.id.trim() : `step-${index + 1}`;
    if (ids.has(id)) {
      return { ok: false, message: `步骤 id 重复：${id}` };
    }
    const prompt = typeof step.prompt === 'string' ? step.prompt.trim() : '';
    if (!prompt) {
      return { ok: false, message: `步骤 ${id} 缺少 prompt` };
    }
    ids.add(id);
    graph.push({
      id,
      prompt,
      dependsOn: [],
      status: 'pending',
      ...(step.context?.trim() ? { context: step.context.trim() } : {}),
      ...(step.subagentType?.trim() ? { subagentType: step.subagentType.trim() } : {}),
      ...(step.model !== undefined ? { model: step.model } : {}),
      ...(step.isolated !== undefined ? { isolated: step.isolated } : {}),
    });
  }
  for (const [index, step] of steps.entries()) {
    const node = graph[index];
    const unique: string[] = [];
    for (const raw of step.dependsOn ?? []) {
      const dep = typeof raw === 'string' ? raw.trim() : '';
      if (!dep) {
        continue;
      }
      if (dep === node.id) {
        return { ok: false, message: `步骤 ${node.id} 不能依赖自身` };
      }
      if (!ids.has(dep)) {
        return { ok: false, message: `步骤 ${node.id} 依赖未知步骤：${dep}` };
      }
      if (!unique.includes(dep)) {
        unique.push(dep);
      }
    }
    node.dependsOn = unique;
  }
  const order = topologicalOrder(graph);
  if (order.length !== graph.length) {
    const cycle = graph
      .filter((step) => !order.includes(step.id))
      .map((step) => step.id)
      .join(', ');
    return { ok: false, message: `步骤依赖存在循环：${cycle}` };
  }
  return { ok: true, graph };
}

/** 状态汇总 */
export interface TaskStepSummary {
  /** 步骤总数 */
  total: number;
  /** 完成数 */
  completed: number;
  /** 失败数 */
  failed: number;
  /** 跳过数 */
  skipped: number;
  /** 取消数 */
  canceled: number;
}

/** 汇总各状态数量（running/pending 不计入计数） */
export function summarizeTaskSteps(graph: readonly TaskStepState[]): TaskStepSummary {
  const summary: TaskStepSummary = {
    total: graph.length,
    completed: 0,
    failed: 0,
    skipped: 0,
    canceled: 0,
  };
  for (const step of graph) {
    if (step.status === 'completed') {
      summary.completed += 1;
    } else if (step.status === 'failed') {
      summary.failed += 1;
    } else if (step.status === 'skipped') {
      summary.skipped += 1;
    } else if (step.status === 'canceled') {
      summary.canceled += 1;
    }
  }
  return summary;
}
