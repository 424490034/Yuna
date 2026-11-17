import type { RuntimeTask } from './mediaRuntimeTask';
import type {
  MediaDownloadTask,
  PersistedMediaDownloadTask,
} from './mediaDownloadTypes';

/**
 * 构造任务快照
 * @param task 运行时任务
 * @returns 快照
 */
export const snapshotTask = (task: RuntimeTask): MediaDownloadTask => ({
  id: task.id,
  url: task.url,
  kind: task.kind,
  outputPath: task.outputPath,
  filename: task.filename,
  status: task.status,
  downloadedBytes: task.downloadedBytes,
  speed: task.speed,
  progress: task.progress,
  progressPercent: task.progressPercent,
  durationMs: task.durationMs,
  processedMs: task.processedMs,
  error: task.error,
  sourcePage: task.sourcePage,
  createdAt: task.createdAt,
  finishedAt: task.finishedAt,
  ...(task.interrupted ? { interrupted: true } : {}),
  ...(task.segmentsTotal !== undefined
    ? { segmentsTotal: task.segmentsTotal }
    : {}),
  ...(task.segmentsCompleted !== undefined
    ? { segmentsCompleted: task.segmentsCompleted }
    : {}),
});

/**
 * 构造持久化任务
 * @param task 运行时任务
 * @returns 含原始请求的持久化任务
 */
export const toPersistedTask = (
  task: RuntimeTask,
): PersistedMediaDownloadTask => ({
  ...snapshotTask(task),
  request: task.request,
});
