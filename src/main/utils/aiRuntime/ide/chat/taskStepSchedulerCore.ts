/**
 * taskStepSchedulerCore — 步骤图调度纯核心（执行体注入，无 IO）。
 *
 * 语义：只有前置全部 completed 的 pending 步骤才就绪；在 maxConcurrency 内启动，
 * 单步超时中止该步，整图超时或外部取消中止全部在跑步骤并取消待跑步骤。
 * 失败策略 fail-fast 立即取消其余步骤，continue 保留独立分支继续。
 */

import {
  TASK_STEP_DEFAULT_CONCURRENCY,
  TASK_STEP_DEFAULT_HEARTBEAT_TIMEOUT_MS,
  TASK_STEP_DEFAULT_STEP_TIMEOUT_MS,
  TASK_STEP_DEFAULT_TOTAL_TIMEOUT_MS,
  TASK_STEP_MAX_CONCURRENCY,
  blockedTaskSteps,
  clampInteger,
  isTaskStepGraphSettled,
  propagateTaskStepFailure,
  readyTaskSteps,
} from './taskStepsCore';
import type { TaskStepFailurePolicy, TaskStepState } from './taskStepsTypes';
import type {
  TaskStepGraphRunParams,
  TaskStepGraphRunResult,
} from './taskStepSchedulerTypes';

export type {
  TaskStepGraphRunParams,
  TaskStepGraphRunResult,
  TaskStepRunParams,
} from './taskStepSchedulerTypes';

/** 错误转可读文本 */
function messageOf(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

/** 执行步骤图，直到结算、失败即停、整图超时或外部取消 */
export async function runTaskStepGraph(
  params: TaskStepGraphRunParams,
): Promise<TaskStepGraphRunResult> {
  const { graph, runStep } = params;
  const limit = clampInteger(
    params.maxConcurrency,
    TASK_STEP_DEFAULT_CONCURRENCY,
    1,
    TASK_STEP_MAX_CONCURRENCY,
  );
  const stepTimeoutMs = clampInteger(
    params.stepTimeoutMs,
    TASK_STEP_DEFAULT_STEP_TIMEOUT_MS,
    1,
    Number.MAX_SAFE_INTEGER,
  );
  const totalTimeoutMs = clampInteger(
    params.totalTimeoutMs,
    TASK_STEP_DEFAULT_TOTAL_TIMEOUT_MS,
    1,
    Number.MAX_SAFE_INTEGER,
  );
  const heartbeatTimeoutMs = clampInteger(
    params.heartbeatTimeoutMs,
    TASK_STEP_DEFAULT_HEARTBEAT_TIMEOUT_MS,
    0,
    Number.MAX_SAFE_INTEGER,
  );
  const policy: TaskStepFailurePolicy = params.failurePolicy ?? 'fail-fast';
  const external = params.signal;
  const controllers = new Map<string, AbortController>();
  const timers = new Set<ReturnType<typeof setTimeout>>();
  // info 每步心跳看门狗定时器（心跳上报即重新计时）
  const heartbeatTimers = new Map<string, ReturnType<typeof setTimeout>>();

  let active = 0;
  let halted = false;
  let settleCalled = false;
  let totalTimer: ReturnType<typeof setTimeout> | undefined;
  let outcome: TaskStepGraphRunResult['status'] = 'completed';
  let settle!: () => void;
  const settled = new Promise<void>((resolve) => {
    settle = resolve;
  });

  /** 结算一次：清理计时器并解析顶层 Promise */
  const finish = (status: TaskStepGraphRunResult['status']): void => {
    if (settleCalled) {
      return;
    }
    settleCalled = true;
    outcome = status;
    for (const timer of timers) {
      clearTimeout(timer);
    }
    timers.clear();
    heartbeatTimers.clear();
    if (totalTimer !== undefined) {
      clearTimeout(totalTimer);
    }
    external?.removeEventListener('abort', onExternalAbort);
    settle();
  };

  /** 中止全部在跑步骤的执行体 */
  const abortRunning = (): void => {
    for (const controller of controllers.values()) {
      controller.abort(new Error('步骤已取消'));
    }
  };

  /** 把待跑与在跑步骤统一置为取消 */
  const cancelAll = (): void => {
    for (const step of graph) {
      if (step.status === 'pending' || step.status === 'running') {
        step.status = 'canceled';
        step.error = '步骤已取消';
      }
    }
    abortRunning();
  };

  /** 外部取消：立即取消全部并结算 */
  const onExternalAbort = (): void => {
    if (halted) {
      return;
    }
    halted = true;
    cancelAll();
    finish('canceled');
  };

  /** 整图超时：立即取消全部并结算 */
  const onTotalTimeout = (): void => {
    if (halted) {
      return;
    }
    halted = true;
    cancelAll();
    finish('timed-out');
  };

  /** 无在跑步骤且全部终态时收敛 */
  const finishIfSettled = (): void => {
    if (halted || active > 0 || !isTaskStepGraphSettled(graph)) {
      return;
    }
    const failed = graph.some((step) => step.status === 'failed');
    finish(failed ? 'failed' : 'completed');
  };

  /** 失败即停：取消待跑与在跑步骤并结算 */
  const haltAfterFailure = (): void => {
    if (halted) {
      return;
    }
    halted = true;
    for (const step of graph) {
      if (step.status === 'pending' || step.status === 'running') {
        step.status = 'canceled';
        step.error = '失败即停：已取消';
      }
    }
    abortRunning();
    finish('failed');
  };

  /** 步骤心跳超时：标记失败并按策略中止其余步骤 */
  const onHeartbeatTimeout = (stepId: string): void => {
    const step = graph.find((candidate) => candidate.id === stepId);
    if (!step || step.status !== 'running') {
      return;
    }
    heartbeatTimers.delete(stepId);
    step.status = 'failed';
    step.error = `步骤心跳超时（${heartbeatTimeoutMs}ms 未上报）`;
    propagateTaskStepFailure(graph, stepId);
    controllers.get(stepId)?.abort(new Error('步骤心跳超时'));
    if (policy === 'fail-fast') {
      haltAfterFailure();
    } else {
      finishIfSettled();
    }
  };

  /** 重新计时步骤心跳看门狗（心跳超时配置为 0 时不启用） */
  const armHeartbeat = (stepId: string): void => {
    if (heartbeatTimeoutMs <= 0) {
      return;
    }
    const existing = heartbeatTimers.get(stepId);
    if (existing !== undefined) {
      clearTimeout(existing);
      timers.delete(existing);
    }
    const timer = setTimeout(() => onHeartbeatTimeout(stepId), heartbeatTimeoutMs);
    (timer as { unref?: () => void }).unref?.();
    timers.add(timer);
    heartbeatTimers.set(stepId, timer);
  };

  /** 拉起一个就绪步骤 */
  const launch = (step: TaskStepState): void => {
    step.status = 'running';
    active += 1;
    const controller = new AbortController();
    controllers.set(step.id, controller);
    armHeartbeat(step.id);
    const onStepExternal = (): void => {
      controller.abort(new Error('步骤已取消'));
    };
    external?.addEventListener('abort', onStepExternal, { once: true });
    const stepTimer = setTimeout(() => {
      if (step.status !== 'running') {
        return;
      }
      step.status = 'failed';
      step.error = `步骤超时（${stepTimeoutMs}ms）`;
      propagateTaskStepFailure(graph, step.id);
      controller.abort(new Error('步骤超时'));
      if (policy === 'fail-fast') {
        haltAfterFailure();
      } else {
        finishIfSettled();
      }
    }, stepTimeoutMs);
    timers.add(stepTimer);
    void (async () => {
      try {
        await runStep({
          step,
          signal: controller.signal,
          heartbeat: () => {
            if (step.status === 'running') {
              armHeartbeat(step.id);
            }
          },
        });
        if (step.status === 'running') {
          step.status = 'completed';
        }
      } catch (error) {
        if (step.status === 'running') {
          step.status = 'failed';
          step.error = messageOf(error);
          propagateTaskStepFailure(graph, step.id);
          if (policy === 'fail-fast') {
            haltAfterFailure();
          }
        }
      } finally {
        clearTimeout(stepTimer);
        timers.delete(stepTimer);
        const heartbeatTimer = heartbeatTimers.get(step.id);
        if (heartbeatTimer !== undefined) {
          clearTimeout(heartbeatTimer);
          timers.delete(heartbeatTimer);
          heartbeatTimers.delete(step.id);
        }
        external?.removeEventListener('abort', onStepExternal);
        controllers.delete(step.id);
        active -= 1;
        if (!halted) {
          pump();
          finishIfSettled();
        }
      }
    })();
  };

  /** 调度循环：先补记被阻断步骤，再在并发上限内拉起就绪步骤 */
  const pump = (): void => {
    if (halted) {
      return;
    }
    for (const step of blockedTaskSteps(graph)) {
      step.status = 'skipped';
      step.error = step.error ?? '前置步骤未完成';
    }
    while (active < limit) {
      const [next] = readyTaskSteps(graph);
      if (!next) {
        return;
      }
      launch(next);
    }
  };

  external?.addEventListener('abort', onExternalAbort, { once: true });
  if (external?.aborted) {
    onExternalAbort();
  }
  if (!halted) {
    totalTimer = setTimeout(onTotalTimeout, totalTimeoutMs);
    (totalTimer as { unref?: () => void }).unref?.();
    pump();
    finishIfSettled();
  }
  await settled;
  return { status: outcome, steps: graph };
}
