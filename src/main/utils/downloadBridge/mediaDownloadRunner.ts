import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawn, type ChildProcess } from 'node:child_process';
import { getFfmpegPath } from '../node/ffmpeg';
import { DEFAULT_MEDIA_LIMITS } from '../mediaDownload/constants';
import {
  listMergeSegments,
  MediaMergeError,
  runManualMerge,
} from '../mediaDownload/manualMerge';
import { BridgeError } from './errors';
import { createPlanRunner } from './mediaDownloadPlan';
import { createSegmentPollScheduler } from './mediaSegmentEngine';
import { assertSafeDownloadUrl, sanitizeReferer, sanitizeUserAgent } from './security';
import {
  DEFAULT_MAX_FINISHED_TASKS,
  DEFAULT_TASK_TTL_MS,
  isTerminal,
  resolveMediaKind,
  resolveOutputFilename,
  resolveOutputPath,
} from './mediaDownloadModel';
import { createProbeRunner } from './mediaDownloadProbe';
import {
  createTaskOps,
  snapshotTask,
  toPersistedTask,
  type RuntimeTask,
} from './mediaDownloadTaskOps';
import type {
  MediaDownloadRequest,
  MediaDownloadTask,
  MediaDownloader,
  MediaDownloaderOptions,
  MediaSpawn,
} from './mediaDownloadTypes';

/**
 * 创建媒体下载器
 * @param options 参数
 * @returns 下载器
 */
export const createMediaDownloader = (
  options: MediaDownloaderOptions = {},
): MediaDownloader => {
  const spawnProcess: MediaSpawn =
    options.spawnProcess ??
    ((command, args, spawnOptions) => spawn(command, args, spawnOptions));
  const now = options.now ?? Date.now;
  const resolveFfmpeg =
    options.resolveFfmpeg ??
    (() => {
      const runtime = getFfmpegPath();
      return { ffmpegPath: runtime.ffmpegPath, ffmpegEnv: runtime.ffmpegEnv };
    });
  const limits = { ...DEFAULT_MEDIA_LIMITS, ...options.limits };
  const ttlMs = options.taskTtlMs ?? DEFAULT_TASK_TTL_MS;
  const maxFinished = options.maxFinishedTasks ?? DEFAULT_MAX_FINISHED_TASKS;
  const tasks = new Map<string, RuntimeTask>();
  const children = new Map<string, ChildProcess>();
  const queue: string[] = [];
  const reservedPaths = new Set<string>();
  const runProbe = createProbeRunner(options, limits);
  const runPlan = createPlanRunner(options, limits);
  const segmentPollScheduler = createSegmentPollScheduler(
    limits.segmentPollMs,
  );
  const taskStore = options.taskStore;

  /**
   * 持久化当前任务快照
   */
  const persist = (): void => {
    if (!taskStore) {
      return;
    }
    void taskStore.save([...tasks.values()].map(toPersistedTask));
  };

  /**
   * 统计活动任务数
   * @returns 活动任务数
   */
  const activeCount = (): number =>
    [...tasks.values()].filter(
      (task) => task.status === 'downloading' || task.status === 'paused',
    ).length;

  /**
   * 清理过期的完成任务
   */
  const pruneFinished = (): void => {
    const finished = [...tasks.values()]
      .filter((task) => isTerminal(task.status))
      .sort((left, right) => left.finishedAt - right.finishedAt);
    const currentTime = now();
    const overflow = Math.max(0, finished.length - maxFinished);
    let removed = false;
    finished.forEach((task, index) => {
      const expired = currentTime - task.finishedAt > ttlMs;
      if (expired || index < overflow) {
        tasks.delete(task.id);
        removed = true;
      }
    });
    if (removed) {
      persist();
    }
  };

  /**
   * 释放路径预留
   * @param task 任务
   */
  const releaseReservation = (task: RuntimeTask): void => {
    reservedPaths.delete(task.outputPath);
  };

  const { launch, pause, resume } = createTaskOps({
    now,
    resolveFfmpeg,
    spawnProcess,
    children,
    releaseReservation,
    onStarted: (task) => options.onStarted?.(snapshotTask(task)),
    onFinished: (task) => options.onFinished?.(snapshotTask(task)),
    persist,
    drainQueue,
    createSegmentEngine: options.createSegmentEngine,
    resolvePlan: options.resolvePlan ?? runPlan,
    segmentPollScheduler: options.segmentPollScheduler ?? segmentPollScheduler,
    segmentLimits: {
      concurrentSegments: limits.concurrentSegments,
      segmentRetries: limits.segmentRetries,
      keyBytes: limits.keyBytes,
    },
  });

  /**
   * 启动队首任务
   */
  function drainQueue(): void {
    while (activeCount() < limits.maxActiveTasks && queue.length > 0) {
      const id = queue.shift();
      const task = id ? tasks.get(id) : undefined;
      if (!task || task.status !== 'queued') {
        continue;
      }
      launch(task, false);
    }
  }

  /**
   * 从持久化存储恢复任务
   * 运行中的任务因重启已无法续传，标记为失败并保留重试请求
   */
  function restoreTasks(): void {
    if (!taskStore) {
      return;
    }
    const restored = taskStore.load();
    if (restored.length === 0) {
      return;
    }
    for (const persisted of restored) {
      if (tasks.has(persisted.id)) {
        continue;
      }
      const interrupted = !isTerminal(persisted.status);
      const partPath = `${persisted.outputPath}.part`;
      if (interrupted) {
        fs.rmSync(partPath, { force: true });
      }
      const task: RuntimeTask = {
        ...persisted,
        status: interrupted ? 'failed' : persisted.status,
        error: interrupted
          ? '应用重启导致媒体任务中断，请重新下载'
          : persisted.error,
        finishedAt: interrupted ? now() : persisted.finishedAt,
        ...(interrupted ? { interrupted: true } : {}),
        partPath,
        request: persisted.request,
        retried: false,
        generation: 0,
      };
      tasks.set(task.id, task);
    }
    pruneFinished();
    persist();
  }

  restoreTasks();

  /**
   * 获取允许手动合并的任务
   * @param id 任务标识
   * @returns 运行时任务
   */
  const requireMergeTask = (id: string): RuntimeTask => {
    pruneFinished();
    const task = tasks.get(id);
    if (!task) {
      throw new BridgeError(
        'media-invalid-request',
        '媒体任务不存在',
        404,
        'MEDIA_TASK_NOT_FOUND',
      );
    }
    if (
      task.status === 'queued' ||
      task.status === 'downloading'
    ) {
      throw new BridgeError(
        'media-invalid-request',
        '媒体任务正在写入，暂不能手动合并',
        409,
        'MEDIA_MERGE_ACTIVE',
      );
    }
    return task;
  };

  /**
   * 转换手动合并错误
   * @param error 原始异常
   * @returns 桥接错误
   */
  const toMergeError = (error: unknown): BridgeError => {
    if (error instanceof BridgeError) {
      return error;
    }
    if (error instanceof MediaMergeError) {
      return new BridgeError(
        error.statusCode >= 500 ? 'media-unsupported' : 'media-invalid-request',
        error.message,
        error.statusCode,
        error.code,
      );
    }
    return new BridgeError(
      'media-invalid-request',
      error instanceof Error ? error.message : '手动合并失败',
      500,
      'MEDIA_MERGE_FAILED',
    );
  };

  return {
    async start(request: MediaDownloadRequest): Promise<MediaDownloadTask> {
      const url = await assertSafeDownloadUrl(request.url, {
        resolveHost: options.resolveHost,
        allowPrivateHosts: options.allowPrivateHosts,
      });
      const kind = resolveMediaKind(url, request.media);
      if (request.media?.drm || request.media?.encrypted) {
        throw new BridgeError('media-protected', '不支持 DRM 或加密媒体流', 400);
      }
      pruneFinished();
      const normalized: MediaDownloadRequest = {
        ...request,
        url: url.toString(),
        referrer: sanitizeReferer(request.referrer),
        userAgent: sanitizeUserAgent(request.userAgent),
      };
      const probe = await runProbe(normalized, kind);
      if (probe.drm) {
        throw new BridgeError('media-protected', '不支持 DRM 或加密媒体流', 400);
      }
      if (probe.live) {
        throw new BridgeError('media-unsupported', '暂不支持下载直播媒体清单', 400);
      }
      if (
        probe.segmentCount > limits.maxSegments ||
        probe.variantCount > limits.maxSegments
      ) {
        throw new BridgeError('media-limit', '媒体分片数量超出限制', 400);
      }
      const dir = path.resolve(request.dir);
      fs.mkdirSync(dir, { recursive: true });
      const filename = resolveOutputFilename(request.filename, url);
      const outputPath = resolveOutputPath(dir, filename, reservedPaths);
      reservedPaths.add(outputPath);
      const task: RuntimeTask = {
        id: randomUUID(),
        url: normalized.url,
        kind,
        outputPath,
        filename: path.basename(outputPath),
        status: 'queued',
        downloadedBytes: 0,
        speed: '',
        progress: '',
        progressPercent: null,
        durationMs: probe.durationMs,
        processedMs: 0,
        error: '',
        sourcePage: request.media?.sourcePage ?? '',
        createdAt: now(),
        finishedAt: 0,
        partPath: `${outputPath}.part`,
        request: normalized,
        retried: false,
        generation: 0,
      };
      tasks.set(task.id, task);
      persist();
      options.onCreated?.(snapshotTask(task));
      if (activeCount() >= limits.maxActiveTasks) {
        queue.push(task.id);
        return snapshotTask(task);
      }
      launch(task, false);
      return snapshotTask(task);
    },

    list(): MediaDownloadTask[] {
      pruneFinished();
      return [...tasks.values()]
        .map(snapshotTask)
        .sort((left, right) => right.createdAt - left.createdAt);
    },

    get(id: string): MediaDownloadTask | undefined {
      pruneFinished();
      const task = tasks.get(id);
      return task ? snapshotTask(task) : undefined;
    },

    cancel(id: string): boolean {
      pruneFinished();
      const task = tasks.get(id);
      if (!task || isTerminal(task.status)) {
        return false;
      }
      task.generation += 1;
      task.status = 'cancelled';
      task.finishedAt = now();
      task.child = undefined;
      task.segmentPhase = undefined;
      task.segmentDownloaders?.forEach((downloader) => {
        void downloader.cancel();
      });
      task.segmentDownloaders = undefined;
      const queuedIndex = queue.indexOf(id);
      if (queuedIndex >= 0) {
        queue.splice(queuedIndex, 1);
      }
      const child = children.get(id);
      if (child && !child.killed) {
        child.kill('SIGKILL');
      }
      children.delete(id);
      fs.rmSync(task.partPath, { force: true });
      if (task.tempDir) {
        fs.rmSync(task.tempDir, { recursive: true, force: true });
        task.tempDir = undefined;
      }
      releaseReservation(task);
      persist();
      options.onFinished?.(snapshotTask(task));
      drainQueue();
      return true;
    },

    async pause(id: string): Promise<boolean> {
      pruneFinished();
      const task = tasks.get(id);
      if (!task) {
        return false;
      }
      return pause(task);
    },

    async resume(id: string): Promise<boolean> {
      pruneFinished();
      const task = tasks.get(id);
      if (!task) {
        return false;
      }
      return resume(task);
    },

    retry(id: string): MediaDownloadTask | null {
      pruneFinished();
      const task = tasks.get(id);
      if (!task || !isTerminal(task.status) || task.status === 'completed') {
        return null;
      }
      const dir = path.dirname(task.outputPath);
      const outputPath = resolveOutputPath(
        dir,
        task.filename,
        reservedPaths,
      );
      task.outputPath = outputPath;
      task.filename = path.basename(outputPath);
      task.partPath = `${outputPath}.part`;
      task.status = 'queued';
      task.downloadedBytes = 0;
      task.speed = '';
      task.progress = '';
      task.progressPercent = null;
      task.processedMs = 0;
      task.error = '';
      task.finishedAt = 0;
      task.interrupted = false;
      task.retried = false;
      task.child = undefined;
      task.generation += 1;
      task.segmentDownloaders = undefined;
      task.segmentPhase = undefined;
      task.tempDir = undefined;
      task.segmentsCompleted = undefined;
      task.segmentsTotal = undefined;
      reservedPaths.add(outputPath);
      persist();
      if (activeCount() >= limits.maxActiveTasks) {
        queue.push(task.id);
      } else {
        launch(task, false);
      }
      return snapshotTask(task);
    },

    clearFinished(): number {
      pruneFinished();
      const finished = [...tasks.values()].filter((task) =>
        isTerminal(task.status),
      );
      finished.forEach((task) => {
        tasks.delete(task.id);
      });
      if (finished.length > 0) {
        persist();
      }
      return finished.length;
    },

    async listMergeSegments(id: string) {
      const task = requireMergeTask(id);
      try {
        return await listMergeSegments({
          taskDir: path.dirname(task.outputPath),
          excludePaths: [task.outputPath, task.partPath],
        });
      } catch (error) {
        throw toMergeError(error);
      }
    },

    async mergeSegments(request) {
      const task = requireMergeTask(request.id);
      try {
        const result = await runManualMerge({
          taskDir: path.dirname(task.outputPath),
          segments: request.segments,
          ...(request.filename ? { filename: request.filename } : {}),
          fallbackFilename: task.filename,
          excludePaths: [task.outputPath, task.partPath],
          reserved: reservedPaths,
        });
        reservedPaths.add(result.outputPath);
        return {
          taskId: task.id,
          ...result,
          tasks: [...tasks.values()]
            .map(snapshotTask)
            .sort((left, right) => right.createdAt - left.createdAt),
        };
      } catch (error) {
        throw toMergeError(error);
      }
    },

    dispose(): void {
      children.forEach((child) => {
        if (!child.killed) {
          child.kill('SIGKILL');
        }
      });
      children.clear();
      queue.length = 0;
      tasks.forEach((task) => {
        if (!isTerminal(task.status)) {
          task.generation += 1;
          task.status = 'cancelled';
          task.finishedAt = now();
          task.segmentDownloaders?.forEach((downloader) => {
            void downloader.cancel();
          });
          task.segmentDownloaders = undefined;
          fs.rmSync(task.partPath, { force: true });
          if (task.tempDir) {
            fs.rmSync(task.tempDir, { recursive: true, force: true });
            task.tempDir = undefined;
          }
        }
      });
      tasks.clear();
      reservedPaths.clear();
    },
  };
};

