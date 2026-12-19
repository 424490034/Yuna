/**
 * 会话文件维护（磁盘扫描 → GC 判定 → 队列执行 → 续跑规划）
 *
 * 口径：
 * - 扫描只发现 `<root>/<workspaceKey>/<threadId>.jsonl` 两层结构；
 * - 活跃由调用方注入（有在途写入的线程一律保留）；
 * - 续跑规划与 GC 同口径扫描，避免两次遍历；删除前可 dry-run；
 * - 删除与回放数据剥离按会话进入后台队列，单会话失败彼此隔离。
 */

import { runQueuedSessionMaintenance } from './sessionMaintenanceRunner';
import type { SessionMaintenanceQueue } from './sessionMaintenanceQueue';
import { resolveSessionGc, type SessionGcResult } from './sessionGcCore';
import { planSessionResume, type SessionResumePlan } from './sessionReloadCore';
import { scanSessionStore, type ScannedSessionFile } from './sessionStoreScanner';
import {
  resolveSessionStripConfigFromSettings,
  type SessionStripPassResult,
  type SessionStripRunOptions,
} from './sessionStripHost';

export { scanSessionStore, type ScannedSessionFile } from './sessionStoreScanner';

/** 维护选项 */
export interface SessionMaintenanceOptions {
  /** 会话存储根 */
  root: string;
  /** 活跃判定 */
  isActive?: (threadId: string) => boolean;
  /** 当前时间 */
  now?: number;
  /** 仅演练 */
  dryRun?: boolean;
  /** 体积阈值 */
  maxSizeBytes?: number;
  /** 年龄阈值 */
  maxAgeMs?: number;
  /** 续跑活跃窗口 */
  resumeWindowMs?: number;
  /** 只把存在未投递结果的会话列为可续跑 */
  resumePendingOnly?: boolean;
  /** 读取存在未投递结果的线程 id（任务日志数据源） */
  pendingResultThreadIds?: () => Promise<readonly string[]>;
  /** 回放数据剥离选项（缺省按设置；设置缺省关闭） */
  strip?: SessionStripRunOptions;
  /** 取消信号（关闭/空闲切换时中止待执行与在途会话任务） */
  signal?: AbortSignal;
  /** 注入维护队列（测试与诊断；缺省使用进程级队列） */
  queue?: SessionMaintenanceQueue;
  /** 单会话失败回调（默认仅记录到结果 errors） */
  onSessionError?: (input: { threadId: string; file: string; error: unknown }) => void;
}

/** 维护结论 */
export interface SessionMaintenanceResult {
  /** 扫描结果 */
  scanned: ScannedSessionFile[];
  /** GC 结论 */
  gc: SessionGcResult;
  /** 续跑规划 */
  resume: SessionResumePlan;
  /** 实际删除的线程 id */
  removed: string[];
  /** 回放数据剥离结论（未启用时缺省） */
  strip?: SessionStripPassResult;
  /** 单会话维护失败说明（失败彼此隔离） */
  errors: string[];
  /** 是否因取消信号提前中止 */
  cancelled: boolean;
}

/**
 * 执行会话文件维护
 *
 * @param options 维护选项
 * @returns 维护结论
 */
export async function runSessionMaintenance(
  options: SessionMaintenanceOptions,
): Promise<SessionMaintenanceResult> {
  const now = options.now ?? Date.now();
  const scanned = await scanSessionStore(options.root, options.isActive);
  // info 未投递结果范围来自任务日志：只把待补投递会话列为可续跑
  if (options.pendingResultThreadIds) {
    const pendingThreads = new Set(await options.pendingResultThreadIds());
    for (const item of scanned) {
      if (pendingThreads.has(item.threadId)) {
        item.meta.hasUndeliveredResult = true;
      }
    }
  }

  const gc = resolveSessionGc({
    candidates: scanned.map((item) => ({
      id: item.threadId,
      sizeBytes: item.sizeBytes,
      updatedAt: item.updatedAt,
      active: item.active,
    })),
    ...(options.maxSizeBytes !== undefined ? { maxSizeBytes: options.maxSizeBytes } : {}),
    ...(options.maxAgeMs !== undefined ? { maxAgeMs: options.maxAgeMs } : {}),
    now,
    dryRun: options.dryRun === true,
  });

  const resume = planSessionResume(
    scanned.map((item) => item.meta),
    {
      now,
      ...(options.resumeWindowMs !== undefined ? { windowMs: options.resumeWindowMs } : {}),
      ...(options.resumePendingOnly !== undefined ? { pendingResultsOnly: options.resumePendingOnly } : {}),
    },
  );

  // 回放数据剥离与 GC 共用同一次扫描与活跃判定；设置缺省关闭时完全跳过
  const stripConfig = resolveSessionStripConfigFromSettings();
  const stripEnabled = options.strip?.enabled ?? stripConfig.enabled;
  const queued = await runQueuedSessionMaintenance({
    targets: scanned.map((item) => ({ threadId: item.threadId, file: item.file, active: item.active })),
    removable: options.dryRun === true ? [] : gc.removable,
    now,
    stripEnabled,
    stripIdleDays: options.strip?.idleDays ?? stripConfig.idleDays,
    stripApply: options.strip?.apply ?? stripConfig.apply,
    ...(options.signal ? { signal: options.signal } : {}),
    ...(options.queue ? { queue: options.queue } : {}),
    ...(options.onSessionError ? { onSessionError: options.onSessionError } : {}),
  });

  const strip: SessionStripPassResult | undefined = queued.strip;
  return {
    scanned,
    gc,
    resume,
    removed: queued.removed,
    ...(strip ? { strip } : {}),
    errors: queued.errors,
    cancelled: queued.cancelled,
  };
}
