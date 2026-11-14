import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawn, type ChildProcess } from 'node:child_process';
import { getFfmpegPath } from '../node/ffmpeg';
import { DEFAULT_MEDIA_LIMITS } from '../mediaDownload/constants';
import { BridgeError } from './errors';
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

  /**
   * 统计活动任务数
   * @returns 活动任务数
   */
  const activeCount = (): number =>
    [...tasks.values()].filter((task) => task.status === 'downloading').length;

  /**
   * 清理过期的完成任务
   */
  const pruneFinished = (): void => {
    const finished = [...tasks.values()]
      .filter((task) => isTerminal(task.status))
      .sort((left, right) => left.finishedAt - right.finishedAt);
    const currentTime = now();
    const overflow = Math.max(0, finished.length - maxFinished);
    finished.forEach((task, index) => {
      const expired = currentTime - task.finishedAt > ttlMs;
      if (expired || index < overflow) {
        tasks.delete(task.id);
      }
    });
  };

  /**
   * 释放路径预留
   * @param task 任务
   */
  const releaseReservation = (task: RuntimeTask): void => {
    reservedPaths.delete(task.outputPath);
  };

  const { launch } = createTaskOps({
    now,
    resolveFfmpeg,
    spawnProcess,
    children,
    releaseReservation,
    onFinished: (task) => options.onFinished?.(snapshotTask(task)),
    drainQueue,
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
      };
      tasks.set(task.id, task);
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
      task.status = 'cancelled';
      task.finishedAt = now();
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
      releaseReservation(task);
      options.onFinished?.(snapshotTask(task));
      drainQueue();
      return true;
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
          task.status = 'cancelled';
          task.finishedAt = now();
          fs.rmSync(task.partPath, { force: true });
        }
      });
      tasks.clear();
      reservedPaths.clear();
    },
  };
};

