// info 会话空闲维护宿主：按线程注册调度器，空闲到点执行内存索引清理
// info 维护任务不读写会话文件，避免与压缩/落盘竞争同一写锁

import { pruneCachedSessionEntries } from './sessionStoreCore';
import {
  createIdleMaintenanceScheduler,
  resolveIdleMaintenanceConfig,
  type IdleMaintenanceConfig,
  type IdleMaintenanceScheduler,
} from './sessionIdleMaintenanceCore';

/** 已注册调度器（线程 id → 调度器与生效配置） */
const schedulers = new Map<
  string,
  { scheduler: IdleMaintenanceScheduler; enabled: boolean; idleMs: number }
>();

/** 注册入参 */
export interface SessionIdleMaintenanceOptions {
  /** 配置原始值（对象或裸阈值；缺省使用默认值） */
  config?: unknown;
  /** 主流程忙碌判定（压缩/落盘/轮次运行中） */
  isBusy?: () => boolean;
  /** 维护失败回调（默认静默） */
  onError?: (error: unknown) => void;
}

/**
 * 执行会话内存索引轻量清理
 * 只丢弃进程内 entries 缓存，下次读取按需从 JSONL 重建；不触碰落盘串行写链。
 */
export function runSessionIndexCompaction(
  threadId: string,
  signal?: AbortSignal,
): void {
  if (signal?.aborted) {
    return;
  }
  pruneCachedSessionEntries(threadId);
}

/** 会话出现新活动：取消待执行维护并中止在途任务 */
export function noteSessionIdleActivity(threadId: string): void {
  schedulers.get(threadId)?.scheduler.markActivity();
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
  if (existing && existing.enabled === config.enabled && existing.idleMs === config.idleMs) {
    existing.scheduler.markSettled();
    return;
  }

  existing?.scheduler.dispose();
  const scheduler = createIdleMaintenanceScheduler({
    config,
    runTask: ({ signal }) => runSessionIndexCompaction(threadId, signal),
    ...(options.isBusy ? { isBusy: options.isBusy } : {}),
    ...(options.onError ? { onError: options.onError } : {}),
  });
  schedulers.set(threadId, {
    scheduler,
    enabled: config.enabled,
    idleMs: config.idleMs,
  });
  scheduler.markSettled();
}

/** 销毁线程空闲维护（线程删除/工作区切换时调用） */
export function disposeSessionIdleMaintenance(threadId: string): void {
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
}
