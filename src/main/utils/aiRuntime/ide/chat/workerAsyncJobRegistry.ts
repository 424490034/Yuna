/**
 * worker 后台作业登记表：把 async-result 帧留作可查询快照。
 * 只保存帧真实提供的字段，不补造运行态信息。
 */

import type { IdeAsyncResultFrame } from '../../../ai/tools/ide/protocol';
import type { AsyncJobJournalRecord, AsyncJobJournalStatus } from './asyncJobJournalCore';
import { trackJobSlots } from './asyncJobReviveCore';
import {
  buildIdeAsyncJobSnapshots,
  type IdeAsyncJobSnapshot,
  type IdeAsyncJobSnapshotSource,
} from './asyncJobSnapshotCore';

/** 登记表容量上限（超出后淘汰最早开始的作业，防长会话泄漏） */
const MAX_WORKER_JOBS = 200;

/** 启动恢复的已结算作业上限 */
const DEFAULT_RESTORED_WORKER_JOBS = 50;

/** 启动恢复的已结算作业保留时长（24 小时，与日志清理窗口一致） */
const DEFAULT_RESTORED_RETENTION_MS = 24 * 60 * 60 * 1000;

/** worker 作业登记表（按作业 id 覆盖更新） */
const workerJobs = new Map<string, IdeAsyncJobSnapshotSource>();

/** worker 作业日志钩子（宿主注入；不注入时仅内存登记） */
export interface WorkerAsyncJobJournalSink {
  /** 登记作业开始 */
  start(input: {
    id: string;
    threadId: string;
    type: IdeAsyncJobSnapshotSource['type'];
    label: string;
    createdAt: number;
    origin: 'worker';
  }): void;
  /** 登记作业结算 */
  settle(id: string, status: Exclude<AsyncJobJournalStatus, 'running'>, now: number): void;
}

/** 当前日志钩子 */
let journalSink: WorkerAsyncJobJournalSink | null = null;

/** 注入 worker 作业日志钩子（宿主启动时装配；传 null 解除） */
export function setWorkerAsyncJobJournal(sink: WorkerAsyncJobJournalSink | null): void {
  journalSink = sink;
}

/**
 * 判定是否属于兼容的 worker 作业 id 形态。
 *
 * 19.4.0 worker 仍发 `bg_<n>`，未来可能切换为两词 slug；两种形态均按不透明 id
 * 原样透传，本函数只做兼容判定，不改写当前 id。
 * @param id 作业 id
 * @returns 命中任一兼容形态返回 true
 */
export function isCompatibleWorkerJobId(id: string): boolean {
  const trimmed = id.trim();
  if (!trimmed) {
    return false;
  }
  return /^bg_[A-Za-z0-9]+$/.test(trimmed) || /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(trimmed);
}

/** 归一次作业类型（保留 eval/task，其余按后台命令展示） */
function normalizeJobType(value: string): IdeAsyncJobSnapshotSource['type'] {
  if (value === 'eval' || value === 'task') {
    return value;
  }
  return 'bash';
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
  // info 只接收约定形态 id（bg_ 或 kebab slug），拒绝外来/非法 id 污染登记表
  if (!id || !isCompatibleWorkerJobId(id)) {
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
  // info 登记表变化同步写入任务日志：已结算记录供下次启动恢复
  journalSink?.start({
    id,
    threadId: frame.sessionKey,
    type,
    label,
    createdAt: startTime,
    origin: 'worker',
  });
  if (status !== 'running') {
    journalSink?.settle(id, status, record.endTime ?? now);
  }
}

/** 列出 worker 作业快照（now 供测试注入） */
export function listWorkerAsyncJobSnapshots(now = Date.now()): IdeAsyncJobSnapshot[] {
  return buildIdeAsyncJobSnapshots([...workerJobs.values()], now);
}

/** 启动恢复选项 */
export interface RestoreWorkerAsyncJobsOptions {
  /** 当前时间（测试注入） */
  now?: number;
  /** 最多恢复条数 */
  maxRecords?: number;
  /** 已结算记录保留时长（毫秒） */
  retentionMs?: number;
}

/** 从任务日志记录还原 worker 作业快照 */
function restoreRecord(record: AsyncJobJournalRecord): IdeAsyncJobSnapshotSource | null {
  if (record.origin !== 'worker' || record.status === 'running') {
    return null;
  }
  const label = record.label.trim() || record.type;
  const endedAt = record.endedAt;
  return {
    id: record.id,
    type: record.type,
    status: record.status,
    label,
    startTime: record.createdAt,
    ...(endedAt !== undefined ? { endTime: endedAt } : {}),
  };
}

/** 从任务日志恢复最近已结算的 worker 作业（过期/超量不恢复，已存在 id 不覆盖） */
export function restoreWorkerAsyncJobs(
  records: readonly AsyncJobJournalRecord[],
  options: RestoreWorkerAsyncJobsOptions = {},
): number {
  const now = options.now ?? Date.now();
  const maxRecords = Math.max(1, Math.floor(options.maxRecords ?? DEFAULT_RESTORED_WORKER_JOBS));
  const retentionMs = Math.max(0, options.retentionMs ?? DEFAULT_RESTORED_RETENTION_MS);
  // info 只处理已结算、未过期且来源为 worker 的记录；id 形态不兼容的记录一并忽略
  const candidates = records.filter((record) => {
    if (record.origin !== 'worker' || record.status === 'running') {
      return false;
    }
    if (!isCompatibleWorkerJobId(record.id)) {
      return false;
    }
    const settledAt = record.endedAt ?? record.createdAt;
    return now - settledAt <= retentionMs;
  });
  // info 复用槽位跟踪检测重复 id，避免同一槽位恢复出多行
  const { slots } = trackJobSlots(
    candidates.map((record) => ({
      id: record.id,
      kind: record.type,
      threadId: record.threadId,
      createdAt: record.createdAt,
      lastHeartbeatAt: record.endedAt ?? record.createdAt,
    })),
  );
  const validIds = new Set(slots);
  const ordered = candidates
    .filter((record) => validIds.has(record.id))
    .sort((left, right) => (right.endedAt ?? right.createdAt) - (left.endedAt ?? left.createdAt))
    .slice(0, maxRecords);
  let restored = 0;
  for (const record of ordered) {
    if (workerJobs.has(record.id)) {
      continue;
    }
    const snapshot = restoreRecord(record);
    if (!snapshot) {
      continue;
    }
    if (workerJobs.size >= MAX_WORKER_JOBS) {
      evictOldestJob();
    }
    workerJobs.set(record.id, snapshot);
    restored += 1;
  }
  return restored;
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
