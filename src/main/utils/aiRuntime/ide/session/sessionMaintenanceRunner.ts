// info 会话文件维护执行器：按会话入后台队列，同一会话串行、全局并发有界、失败隔离

import { createSessionMaintenanceQueue, isSessionMaintenanceAbort, type SessionMaintenanceQueue } from './sessionMaintenanceQueue';
import {
  runSessionMaintenanceTask,
  type SessionMaintenanceTarget,
  type SessionMaintenanceTaskOptions,
  type SessionTaskOutcome,
} from './sessionMaintenanceTask';
import type { SessionStripPassResult } from './sessionStripHost';

export type { SessionMaintenanceTarget } from './sessionMaintenanceTask';

/** 进程级会话文件维护队列 */
const sessionFileQueue = createSessionMaintenanceQueue();

/** 后台维护入参 */
export interface QueuedSessionMaintenanceInput extends SessionMaintenanceTaskOptions {
  /** 扫描目标 */
  targets: readonly SessionMaintenanceTarget[];
  /** 取消信号 */
  signal?: AbortSignal;
  /** 注入队列（缺省使用进程级队列） */
  queue?: SessionMaintenanceQueue;
  /** 单会话失败回调 */
  onSessionError?: (input: { threadId: string; file: string; error: unknown }) => void;
}

/** 后台维护结论 */
export interface QueuedSessionMaintenanceResult {
  /** 实际删除的线程 id（按可清理清单顺序） */
  removed: string[];
  /** 剥离结论（未启用时 undefined） */
  strip?: SessionStripPassResult;
  /** 单会话失败说明 */
  errors: string[];
  /** 是否因取消信号提前中止 */
  cancelled: boolean;
}

/** 取错误描述 */
function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * 取消指定会话的后台维护任务
 *
 * @param threadId 线程 id
 * @returns 取消的任务数
 */
export function cancelSessionMaintenanceTasks(threadId: string): number {
  return sessionFileQueue.cancel(threadId);
}

/**
 * 取消全部会话的后台维护任务
 *
 * @returns 取消的任务数
 */
export function cancelAllSessionMaintenanceTasks(): number {
  return sessionFileQueue.cancelAll();
}

/** 合并剥离结论（按扫描顺序汇总，保证输出确定） */
function mergeStripResult(
  targets: readonly SessionMaintenanceTarget[],
  outcomes: readonly (SessionTaskOutcome | undefined)[],
  stripApply: boolean,
): SessionStripPassResult {
  const result: SessionStripPassResult = {
    scanned: targets.length,
    wouldStrip: 0,
    stripped: 0,
    records: 0,
    bytes: 0,
    skippedActive: 0,
    dryRun: !stripApply,
    errors: [],
  };
  for (let index = 0; index < targets.length; index += 1) {
    const strip = outcomes[index]?.strip;
    if (!strip) {
      continue;
    }
    if (strip.skippedActive) {
      result.skippedActive += 1;
    }
    if (strip.wouldStrip) {
      result.wouldStrip += 1;
    }
    if (strip.stripped) {
      result.stripped += 1;
    }
    result.records += strip.records;
    result.bytes += strip.bytes;
    if (strip.error) {
      result.errors.push(strip.error);
    }
  }
  return result;
}

/** 汇总实际删除的线程 id（保持可清理清单顺序） */
function collectRemoved(
  targets: readonly SessionMaintenanceTarget[],
  outcomes: readonly (SessionTaskOutcome | undefined)[],
  removable: readonly string[],
): string[] {
  const removedSet = new Set<string>();
  for (let index = 0; index < targets.length; index += 1) {
    if (outcomes[index]?.removed) {
      removedSet.add(targets[index].threadId);
    }
  }
  return removable.filter((threadId) => removedSet.has(threadId));
}

/**
 * 在后台队列中执行会话维护
 *
 * 同一会话的任务串行执行；不同会话受全局并发上限约束；
 * 单会话失败只记录到结果，不阻塞其他会话。取消信号会中止待执行与在途任务。
 *
 * @param input 维护目标与配置
 * @returns 删除/剥离结论与失败说明
 */
export async function runQueuedSessionMaintenance(
  input: QueuedSessionMaintenanceInput,
): Promise<QueuedSessionMaintenanceResult> {
  const queue = input.queue ?? sessionFileQueue;
  const removableSet = new Set(input.removable);
  const results: (SessionTaskOutcome | undefined)[] = new Array(input.targets.length);
  const errors: string[] = [];
  let cancelled = input.signal?.aborted === true;
  const tasks: Promise<void>[] = [];
  for (let index = 0; index < input.targets.length; index += 1) {
    const target = input.targets[index];
    // info 既不可清理也无需剥离的会话不进队列，避免空任务占用并发位
    if (!removableSet.has(target.threadId) && !input.stripEnabled) {
      continue;
    }
    if (input.signal?.aborted) {
      cancelled = true;
      break;
    }
    tasks.push(
      queue
        .schedule(
          target.threadId,
          (context) => runSessionMaintenanceTask(target, input, context.signal),
          input.signal,
        )
        .then((outcome) => {
          results[index] = outcome;
          if (outcome.error) {
            errors.push(outcome.error);
            input.onSessionError?.({ threadId: target.threadId, file: target.file, error: outcome.error });
          }
        })
        .catch((error: unknown) => {
          if (isSessionMaintenanceAbort(error)) {
            cancelled = true;
            return;
          }
          errors.push(`${target.file}: ${errorMessage(error)}`);
          input.onSessionError?.({ threadId: target.threadId, file: target.file, error });
        }),
    );
  }
  await Promise.all(tasks);
  const strip = input.stripEnabled
    ? mergeStripResult(input.targets, results, input.stripApply)
    : undefined;
  return {
    removed: collectRemoved(input.targets, results, input.removable),
    ...(strip ? { strip } : {}),
    errors,
    cancelled,
  };
}
