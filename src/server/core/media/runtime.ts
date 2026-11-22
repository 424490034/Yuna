import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type {
  MediaCreateInput,
  MediaDownloadKind,
  MediaProbeSummary,
  MediaTask,
  MediaTaskStore,
  PersistedMediaTask,
} from './types';
import { isTerminalStatus } from './errors';

/** 运行时任务 */
export interface RuntimeTask extends PersistedMediaTask {
  /** 运行代次，用于丢弃过期回调 */
  generation: number;
  /** 取消控制器 */
  controller?: AbortController;
  /** 当前运行 Promise */
  runner?: Promise<void>;
  /** 临时目录 */
  tempDir?: string;
  /** 是否请求暂停 */
  pauseRequested?: boolean;
}

/** 创建运行时任务选项 */
export interface CreateRuntimeTaskOptions {
  /** 创建请求 */
  input: MediaCreateInput;
  /** 媒体类型 */
  kind: MediaDownloadKind;
  /** 规范化地址 */
  url: string;
  /** 目标目录 */
  dir: string;
  /** 输出路径 */
  outputPath: string;
  /** 探测摘要 */
  summary: MediaProbeSummary;
  /** 时间源 */
  now: () => number;
  /** 归属身份标识 */
  ownerId: string;
}

/**
 * 创建运行时任务
 * @param options 创建选项
 * @returns 运行时任务
 */
export const createRuntimeTask = (
  options: CreateRuntimeTaskOptions,
): RuntimeTask => ({
  id: randomUUID(),
  ownerId: options.ownerId,
  url: options.url,
  kind: options.kind,
  dir: options.dir,
  filename: path.basename(options.outputPath),
  outputPath: options.outputPath,
  status: 'queued',
  progress: 0,
  downloadedBytes: 0,
  totalBytes: 0,
  durationMs: options.summary.durationMs,
  segmentsTotal: options.summary.segmentCount,
  segmentsCompleted: 0,
  error: '',
  sourcePage: options.input.sourcePage ?? '',
  createdAt: options.now(),
  updatedAt: options.now(),
  completedAt: 0,
  input: { ...options.input, url: options.url, kind: options.kind },
  generation: 0,
});

/**
 * 生成任务视图
 * @param task 运行时任务
 * @returns 对外任务视图
 */
export const snapshotTask = (task: RuntimeTask): MediaTask => ({
  id: task.id,
  ownerId: task.ownerId,
  url: task.url,
  kind: task.kind,
  dir: task.dir,
  filename: task.filename,
  outputPath: task.outputPath,
  status: task.status,
  progress: task.progress,
  downloadedBytes: task.downloadedBytes,
  totalBytes: task.totalBytes,
  durationMs: task.durationMs,
  segmentsTotal: task.segmentsTotal,
  segmentsCompleted: task.segmentsCompleted,
  error: task.error,
  ...(task.failureReason ? { failureReason: task.failureReason } : {}),
  sourcePage: task.sourcePage,
  createdAt: task.createdAt,
  updatedAt: task.updatedAt,
  completedAt: task.completedAt,
  ...(task.interrupted ? { interrupted: true } : {}),
});

/**
 * 生成持久化任务，剥离源站凭据
 * @param task 运行时任务
 * @returns 持久化任务
 */
export const toPersistedTask = (task: RuntimeTask): PersistedMediaTask => {
  const input: MediaCreateInput = { ...task.input };
  delete input.headers;
  delete input.cookies;
  return {
    ...snapshotTask(task),
    input,
  };
};

/**
 * 从存储恢复任务
 * @param store 任务存储
 * @param now 时间源
 * @returns 任务映射
 */
export const restoreTasks = (
  store: MediaTaskStore | undefined,
  now: () => number,
): Map<string, RuntimeTask> => {
  const tasks = new Map<string, RuntimeTask>();
  for (const persisted of store?.load() ?? []) {
    const unfinished = !isTerminalStatus(persisted.status);
    // 暂停是用户主动状态，重启后保留暂停，等待手动恢复
    const paused = persisted.status === 'paused';
    const interrupted = unfinished && !paused;
    tasks.set(persisted.id, {
      ...persisted,
      status: interrupted ? 'failed' : persisted.status,
      error: interrupted
        ? '服务重启导致媒体任务中断，可重试'
        : persisted.error,
      ...(interrupted ? { failureReason: 'media-interrupted' as const } : {}),
      ...(interrupted || persisted.interrupted ? { interrupted: true } : {}),
      completedAt: interrupted ? now() : persisted.completedAt,
      updatedAt: interrupted ? now() : persisted.updatedAt,
      generation: 0,
    });
  }
  return tasks;
};
