/**
 * subagentWorkerLifecycle — worker 子代理租约与任务生命周期接线
 *
 * 语义：
 * - 设置关闭时不触碰 worker（零开销、零行为变化）；
 * - 启用时在 worker 线程内复用派生策略/步预算核心计算计划，并把租约挂到任务上；
 * - 任务终态/线程移除/取消时释放租约并向 worker 传递取消（不遗留线程）；
 * - worker 启动/计划失败自动回退进程内路径（返回明确原因供日志与调用方判断）。
 */

import { aiLogger } from '../../../../logger';
import {
  getSubagentWorkerPool,
  runSubagentTurnOnWorker,
  type RunSubagentTurnOnWorkerInput,
} from './subagentWorkerHost';
import type { SpawnDecision, SpawnPolicyInput } from '../spawnPolicyCore';
import type { SubagentStepBudget } from '../subagentBudgetCore';
import type { SubagentWorkerLease } from './subagentWorkerPoolCore';
import type { WorkerTurnOutcome } from './subagentWorkerTurnCore';
import { SubagentWorkerError } from './workerErrorCore';

/** 租约开启超时（worker 冷启动与计划计算的硬上限；超时回退进程内路径） */
const WORKER_LEASE_OPEN_TIMEOUT_MS = 10_000;

/** 任务终态等待取消帧的兜底上限（超时则终止 worker，避免租约永久占用） */
const WORKER_TASK_CANCEL_TIMEOUT_MS = 5_000;

/** 任务 id → 在途租约 */
const leases = new Map<string, SubagentWorkerLease>();

/** 任务 id → 退出监听解绑（租约归还时清理，避免监听器累积） */
const leaseExitDetachers = new Map<string, () => void>();

/** 任务 id → 降级原因（同任务失败后不再送回 worker） */
const degradedTasks = new Map<string, string>();

/** 任务 id → 正在开启租约（用于覆盖 acquire/计划计算的等待窗口） */
const pendingLeaseOpens = new Set<string>();

/** 任务 id → 等待窗口内已被释放（登记租约前据此终止 worker） */
const settledLeaseOpens = new Set<string>();

/** 带超时的 promise 包装（超时 reject，调用方回退） */
async function withTimeout<T>(task: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      task,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} 超时（${timeoutMs}ms）`)), timeoutMs);
        timer.unref?.();
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 标记任务 worker 路径降级：终止在途租约，后续轮次直接走进程内路径。
 * 同一轮失败后不得再把任务送回同一 worker，避免重复挂起。
 */
export function degradeSubagentWorkerTask(taskId: string, reason: string): void {
  if (degradedTasks.has(taskId)) {
    return;
  }
  degradedTasks.set(taskId, reason);
  aiLogger.warn(`[subagent-worker] 任务 ${taskId} 降级进程内路径: ${reason}`);
  const lease = leases.get(taskId);
  if (!lease) {
    return;
  }
  leases.delete(taskId);
  leaseExitDetachers.get(taskId)?.();
  leaseExitDetachers.delete(taskId);
  void lease.terminate(reason).catch(() => undefined);
}

/** 查询任务是否已降级（观测/测试） */
export function isSubagentWorkerTaskDegraded(taskId: string): boolean {
  return degradedTasks.has(taskId);
}

/** worker 计划结果 */
export interface SubagentWorkerPlan {
  /** 计划来源：worker 执行 / 设置关闭 / 失败回退 */
  status: 'worker' | 'disabled' | 'fallback';
  /** worker 标识（status=worker） */
  workerId?: string;
  /** 派生决策（status=worker） */
  decision?: SpawnDecision;
  /** 步预算（status=worker；null = 不限制） */
  budget?: SubagentStepBudget | null;
  /** 回退原因（status=fallback） */
  reason?: string;
}

/**
 * 为子代理任务开启 worker 租约并计算计划。
 * 失败不抛出：回退进程内路径，调用方无感。
 */
export async function openSubagentWorkerLease(input: {
  taskId: string;
  spawn: Partial<SpawnPolicyInput> & { requested: number };
  maxSteps: number;
}): Promise<SubagentWorkerPlan> {
  const pool = getSubagentWorkerPool();
  if (!pool.stats().enabled) {
    return { status: 'disabled' };
  }
  pendingLeaseOpens.add(input.taskId);
  settledLeaseOpens.delete(input.taskId);
  try {
    let lease: SubagentWorkerLease;
    try {
      lease = await withTimeout(pool.acquire(), WORKER_LEASE_OPEN_TIMEOUT_MS, 'worker 租约获取');
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      aiLogger.warn(`[subagent-worker] 租约获取失败，回退进程内路径: ${reason}`);
      return { status: 'fallback', reason };
    }
    // info 等待期间任务已结束：立即终止并归还 worker，绝不登记到任务
    if (settledLeaseOpens.has(input.taskId)) {
      void lease.terminate('任务已结束').catch(() => undefined);
      aiLogger.info(`[subagent-worker] 任务 ${input.taskId} 在租约等待期间结束，terminate worker`);
      return { status: 'fallback', reason: '任务已结束' };
    }
    try {
      const plan = await withTimeout(
        planOnLease(lease, input),
        WORKER_LEASE_OPEN_TIMEOUT_MS,
        'worker 计划计算',
      );
      // info 计划计算期间任务已结束：同样终止而非登记，避免租约永久占用
      if (settledLeaseOpens.has(input.taskId)) {
        void lease.terminate('任务已结束').catch(() => undefined);
        aiLogger.info(`[subagent-worker] 任务 ${input.taskId} 在计划计算期间结束，terminate worker`);
        return { status: 'fallback', reason: '任务已结束' };
      }
      leases.set(input.taskId, lease);
      // info 崩溃即释放登记：任务侧仍按原路径收尾，worker 归属信息只用于日志/观测
      const detachExit = lease.onExit((reason) => {
        leases.delete(input.taskId);
        leaseExitDetachers.delete(input.taskId);
        aiLogger.warn(`[subagent-worker] worker 退出，任务 ${input.taskId} 回退进程内收尾: ${reason}`);
      });
      leaseExitDetachers.set(input.taskId, detachExit);
      return {
        status: 'worker',
        workerId: lease.workerId,
        decision: plan.decision,
        budget: plan.budget,
      };
    } catch (error) {
      void lease.terminate('计划计算失败').catch(() => undefined);
      const reason = error instanceof Error ? error.message : String(error);
      aiLogger.warn(`[subagent-worker] 计划计算失败，回退进程内路径: ${reason}`);
      return { status: 'fallback', reason };
    }
  } finally {
    pendingLeaseOpens.delete(input.taskId);
    settledLeaseOpens.delete(input.taskId);
  }
}

/** 直接使用已获取租约计算计划（拆出便于超时包装与单测） */
async function planOnLease(
  lease: SubagentWorkerLease,
  input: { spawn: Partial<SpawnPolicyInput> & { requested: number }; maxSteps: number },
): Promise<{ decision: SpawnDecision; budget: SubagentStepBudget | null }> {
  const [decision, budget] = await Promise.all([
    lease.call<SpawnDecision>('planSpawn', input.spawn),
    lease.call<SubagentStepBudget | null>('planBudget', input.maxSteps),
  ]);
  return { decision, budget };
}

/** 释放任务租约（幂等；终态回调与移除线程共用） */
export function releaseSubagentWorkerTask(taskId: string, reason?: string): void {
  degradedTasks.delete(taskId);
  // info 覆盖等待窗口：租约尚未登记时先打墓碑，open 返回后据此直接终止 worker
  if (pendingLeaseOpens.has(taskId)) {
    settledLeaseOpens.add(taskId);
  }
  const lease = leases.get(taskId);
  if (!lease) {
    return;
  }
  leases.delete(taskId);
  leaseExitDetachers.get(taskId)?.();
  leaseExitDetachers.delete(taskId);
  // info 先传递取消，等响应完整发送/工具循环结束后再归还；超时则终止 worker 防泄漏
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(() => {
      timedOut = true;
      resolve();
    }, WORKER_TASK_CANCEL_TIMEOUT_MS);
    timer.unref?.();
  });
  // info 异步包装吞掉同步抛出：取消帧失败不得阻断租约归还
  const cancel = (async (): Promise<void> => {
    try {
      await lease.call('cancelTurn', taskId, reason ?? '任务已结束');
    } catch {
      // info 取消帧失败不阻塞归还：超时路径仍由 terminate 兜底
    }
  })();
  void Promise.race([cancel, timeout]).finally(() => {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
    if (timedOut) {
      void lease.terminate(reason ?? '任务结束取消超时').catch(() => undefined);
      return;
    }
    lease.release();
  });
}

/** 查询任务 worker 归属（观测/日志/RPC） */
export function getSubagentWorkerTaskId(taskId: string): string | undefined {
  return leases.get(taskId)?.workerId;
}

/** 在途租约数量（测试与观测） */
export function countSubagentWorkerLeases(): number {
  return leases.size;
}

/** 在 worker 线程执行一轮子代理循环（优先复用任务已开启的租约） */
export function runSubagentTurnViaWorker(
  input: RunSubagentTurnOnWorkerInput & { taskId?: string },
): Promise<WorkerTurnOutcome> {
  // info 已降级任务直接拒绝：适配器按首事件前失败语义切回进程内路径
  const reason = input.taskId ? degradedTasks.get(input.taskId) : undefined;
  if (reason !== undefined) {
    return Promise.reject(
      new SubagentWorkerError('WORKER_TASK_DEGRADED', `任务已降级进程内路径: ${reason}`),
    );
  }
  const lease = input.taskId ? leases.get(input.taskId) : undefined;
  return runSubagentTurnOnWorker({
    ...input,
    ...(lease ? { lease } : {}),
  });
}
