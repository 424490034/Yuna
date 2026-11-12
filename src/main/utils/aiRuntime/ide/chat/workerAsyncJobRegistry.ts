/**
 * worker 后台作业登记表：把 async-result 帧留作可查询快照。
 * 只保存帧真实提供的字段，不补造运行态信息。
 */

import type { IdeAsyncResultFrame } from '../../../ai/tools/ide/protocol';
import {
  buildIdeAsyncJobSnapshots,
  type IdeAsyncJobSnapshot,
  type IdeAsyncJobSnapshotSource,
} from './asyncJobSnapshotCore';

/** 登记表容量上限（超出后淘汰最早开始的作业，防长会话泄漏） */
const MAX_WORKER_JOBS = 200;

/** worker 作业登记表（按作业 id 覆盖更新） */
const workerJobs = new Map<string, IdeAsyncJobSnapshotSource>();

/** 归一次作业类型（worker 侧以 eval 为主，其余按后台命令展示） */
function normalizeJobType(value: string): IdeAsyncJobSnapshotSource['type'] {
  return value === 'eval' ? 'eval' : 'bash';
}

/** 归一次作业状态（未知状态按已结算处理） */
function normalizeJobStatus(value: string): IdeAsyncJobSnapshotSource['status'] {
  switch (value) {
    case 'running':
    case 'completed':
    case 'failed':
    case 'cancelled':
      return value;
    default:
      return 'completed';
  }
}

/** 淘汰最早开始的登记项 */
function evictOldestJob(): void {
  let oldestId: string | null = null;
  let oldestStart = Number.POSITIVE_INFINITY;
  for (const [id, job] of workerJobs) {
    if (job.startTime < oldestStart) {
      oldestStart = job.startTime;
      oldestId = id;
    }
  }
  if (oldestId) {
    workerJobs.delete(oldestId);
  }
}

/**
 * 登记或更新 worker 作业快照。
 * @param frame worker 回推的结果帧
 * @param now 当前时间（测试注入）
 */
export function recordWorkerAsyncJobResult(
  frame: IdeAsyncResultFrame,
  now = Date.now(),
): void {
  const id = frame.job.id.trim();
  if (!id) {
    return;
  }
  const existing = workerJobs.get(id);
  const type = normalizeJobType(frame.job.type);
  const status = normalizeJobStatus(frame.job.status);
  const label = frame.job.label?.trim() || existing?.label || type;
  const startTime =
    typeof frame.job.startTime === 'number' && Number.isFinite(frame.job.startTime)
      ? frame.job.startTime
      : existing?.startTime ?? now;
  if (!existing && workerJobs.size >= MAX_WORKER_JOBS) {
    evictOldestJob();
  }
  const record: IdeAsyncJobSnapshotSource = {
    id,
    type,
    status,
    label,
    startTime,
    ...(status === 'running' ? {} : { endTime: existing?.endTime ?? now }),
    ...(status === 'completed' ? { resultText: frame.text } : {}),
    ...(status === 'failed' || status === 'cancelled' ? { errorText: frame.text } : {}),
  };
  workerJobs.set(id, record);
}

/**
 * 列出 worker 作业快照。
 * @param now 当前时间（测试注入）
 */
export function listWorkerAsyncJobSnapshots(now = Date.now()): IdeAsyncJobSnapshot[] {
  return buildIdeAsyncJobSnapshots([...workerJobs.values()], now);
}

/** 判断作业是否由 worker 登记 */
export function hasWorkerAsyncJob(jobId: string): boolean {
  return workerJobs.has(jobId);
}

/** 清空登记表（测试与生命周期清理用） */
export function clearWorkerAsyncJobs(): void {
  workerJobs.clear();
}

/**
 * 合并多来源任务快照并排序：开始时间倒序，同一时刻按 id 倒序。
 * 相同 id 以先出现的来源为准。
 * @param sources 任务快照来源列表
 */
export function mergeAsyncJobSnapshots(
  ...sources: ReadonlyArray<readonly IdeAsyncJobSnapshot[]>
): IdeAsyncJobSnapshot[] {
  const byId = new Map<string, IdeAsyncJobSnapshot>();
  for (const source of sources) {
    for (const job of source) {
      if (!byId.has(job.id)) {
        byId.set(job.id, job);
      }
    }
  }
  return [...byId.values()].sort(
    (left, right) =>
      right.startTime - left.startTime ||
      (left.id < right.id ? 1 : left.id > right.id ? -1 : 0),
  );
}
