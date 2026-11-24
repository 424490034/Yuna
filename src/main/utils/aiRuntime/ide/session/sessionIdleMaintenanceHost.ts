// info 会话空闲维护宿主：按线程注册调度器，空闲到点执行内存索引清理
// info 维护任务不读写会话文件，避免与压缩/落盘竞争同一写锁
// info 切换/新建/删除统一走串行队列 + 代际判定：旧会话的迟到维护不得落到新焦点

import {
  cancelAllSessionMaintenanceTasks,
  cancelSessionMaintenanceTasks,
} from './sessionMaintenanceRunner';
import { pruneCachedSessionEntries } from './sessionStoreCore';
import {
  createIdleMaintenanceScheduler,
  createSerialTaskQueue,
  resolveIdleMaintenanceConfig,
  type IdleMaintenanceConfig,
  type IdleMaintenanceScheduler,
  type IdleMaintenanceTaskContext,
} from './sessionIdleMaintenanceCore';

/** 已注册调度器（线程 id → 调度器与生效配置） */
const schedulers = new Map<
  string,
  {
    scheduler: IdleMaintenanceScheduler;
    enabled: boolean;
    idleMs: number;
    hasExtraTask: boolean;
  }
>();

/** 焦点切换串行队列：并发切换按调用顺序逐个生效 */
const focusQueue = createSerialTaskQueue();

/** 注册入参 */
export interface SessionIdleMaintenanceOptions {
  /** 配置原始值（对象或裸阈值；缺省使用默认值） */
  config?: unknown;
  /** 主流程忙碌判定（压缩/落盘/轮次运行中） */
  isBusy?: () => boolean;
  /** 维护失败回调（默认静默） */
  onError?: (error: unknown) => void;
  /** 附加轻量任务（与内存清理同批执行；代际失效由 context 判定） */
  extraTask?: (context: IdleMaintenanceTaskContext) => void | Promise<void>;
}

/**
 * 执行会话内存索引轻量清理
 * 只丢弃进程内 entries 缓存，下次读取按需从 JSONL 重建；不触碰落盘串行写链。
 * 代际失效（新活动/切换/销毁）时直接跳过，防旧会话维护误清理新状态。
 */
export function runSessionIndexCompaction(
  threadId: string,
  context?: Pick<IdleMaintenanceTaskContext, 'signal' | 'isCurrent'>,
): void {
  if (context?.signal?.aborted) {
    return;
  }
  if (context && !context.isCurrent()) {
    return;
  }
  pruneCachedSessionEntries(threadId);
}

/** 会话出现新活动：换代作废待执行与在途维护（迟到结果不再生效） */
export function noteSessionIdleActivity(threadId: string): void {
  schedulers.get(threadId)?.scheduler.markActivity();
  // info 新活动同时取消该会话排队中的文件删除/剥离任务，避免与新写入竞争
  cancelSessionMaintenanceTasks(threadId);
}

/** 取消待执行与在途维护（保留调度器与配置，供后续静默重新排程） */
export function cancelSessionIdleMaintenance(threadId: string): void {
  schedulers.get(threadId)?.scheduler.cancel();
  cancelSessionMaintenanceTasks(threadId);
}

/**
 * 会话进入静默：按阈值重新排程空闲维护
 * 配置变化时重建调度器，避免旧阈值继续生效。
 */
export function noteSessionIdleSettled(
  threadId: string,
  options: SessionIdleMaintenanceOptions = {},
): void {
  const config: IdleMaintenanceConfig = resolveIdleMaintenanceConfig(options.config);
  const existing = schedulers.get(threadId);
  const hasExtraTask = options.extraTask !== undefined;
  if (
    existing &&
    existing.enabled === config.enabled &&
    existing.idleMs === config.idleMs &&
    existing.hasExtraTask === hasExtraTask
  ) {
    existing.scheduler.markSettled();
    return;
  }

  existing?.scheduler.dispose();
  const scheduler = createIdleMaintenanceScheduler({
    config,
    // info 先做内存清理，再执行附加任务（如停滞等待者守卫）；代际失效由 context 判定
    runTask: async (context) => {
      runSessionIndexCompaction(threadId, context);
      if (options.extraTask) {
        await options.extraTask(context);
      }
    },
    ...(options.isBusy ? { isBusy: options.isBusy } : {}),
    ...(options.onError ? { onError: options.onError } : {}),
  });
  schedulers.set(threadId, {
    scheduler,
    enabled: config.enabled,
    idleMs: config.idleMs,
    hasExtraTask,
  });
  scheduler.markSettled();
}

/** 销毁线程空闲维护（线程删除/工作区切换时调用） */
export function disposeSessionIdleMaintenance(threadId: string): void {
  // info 线程销毁同时取消排队中的维护任务（关闭语义）
  cancelSessionMaintenanceTasks(threadId);
  const existing = schedulers.get(threadId);
  if (!existing) {
    return;
  }
  existing.scheduler.dispose();
  schedulers.delete(threadId);
}

/** 销毁全部空闲维护（进程退出/测试清理） */
export function disposeAllSessionIdleMaintenance(): void {
  for (const entry of schedulers.values()) {
    entry.scheduler.dispose();
  }
  schedulers.clear();
  // info 进程退出/测试清理时一并取消全部排队维护任务
  cancelAllSessionMaintenanceTasks();
}

/**
 * 应用会话焦点切换（串行）
 *
 * 切换会话即作废旧会话的待执行/在途维护，并清掉切入线程可能残留的旧调度器（id 复用防护）；
 * 进入的会话在下一轮结束时重新排程。并发切换按调用顺序串行执行，最终状态确定。
 */
export function applySessionIdleFocusChange(
  previousThreadId: string | null | undefined,
  nextThreadId: string | null | undefined,
): Promise<void> {
  return focusQueue.run(() => {
    if (previousThreadId) {
      cancelSessionIdleMaintenance(previousThreadId);
    }
    if (nextThreadId && nextThreadId !== previousThreadId) {
      // info 切入线程可能复用了已删除线程 id：先销毁旧调度器再交给本轮静默重新排程
      disposeSessionIdleMaintenance(nextThreadId);
    }
  });
}

/** 观测：线程是否仍有待执行/在途维护（测试与诊断） */
export function isSessionIdleMaintenanceActive(threadId: string): boolean {
  const existing = schedulers.get(threadId);
  return existing ? existing.scheduler.isArmed || existing.scheduler.isRunning : false;
}

/** 观测：线程当前维护代际（无调度器时为 null） */
export function readSessionIdleMaintenanceEpoch(threadId: string): number | null {
  return schedulers.get(threadId)?.scheduler.epoch ?? null;
}
