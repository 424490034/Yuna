import fs from 'node:fs/promises';
import { ensureDirectory } from '../directoryPolicy';
import { isTerminalStatus, MediaError, toMediaError } from './errors';
import { createProcessFfmpegRunner, resolveHeadlessFfmpegPath } from './ffmpeg';
import { mergeMediaLimits } from './limits';
import { assertSafeMediaUrl, probeHeadlessMedia, resolveHeadlessPlan } from './probe';
import {
  buildMediaHeaders,
  resolveMediaKind,
  resolveOutputFilename,
  resolveOutputPath,
} from './request';
import { runMediaTask, type RunTaskContext } from './runTask';
import {
  createRuntimeTask,
  restoreTasks,
  snapshotTask,
  toPersistedTask,
  type RuntimeTask,
} from './runtime';
import { createHttpSegmentEngine } from './segmentEngine';
import {
  cancelMediaTask,
  clearFinishedMediaTasks,
  disposeMediaTasks,
  pauseMediaTask,
  resumeMediaTask,
  retryMediaTask,
  waitForMediaCompletion,
  type TaskControlState,
} from './taskControls';
import type {
  MediaCreateInput,
  MediaFfmpegStatus,
  MediaProbeSummary,
  MediaService,
  MediaServiceDeps,
  MediaTask,
  MediaTaskQuery,
} from './types';

/**
 * 创建 Headless 媒体服务
 * @param deps 服务依赖
 * @returns 媒体服务
 */
export const createMediaService = (deps: MediaServiceDeps): MediaService => {
  const now = deps.now ?? Date.now;
  const limits = mergeMediaLimits(deps.limits);
  const tasks = restoreTasks(deps.taskStore, now);
  const reserved = new Set([...tasks.values()].map((task) => task.outputPath));
  const engine = deps.segmentEngine ?? createHttpSegmentEngine();
  const ffmpeg =
    deps.ffmpegPath !== undefined
      ? { path: deps.ffmpegPath, source: deps.ffmpegPath ? 'injected' : 'none' }
      : resolveHeadlessFfmpegPath();
  const ffmpegRunner = deps.ffmpegRunner ?? createProcessFfmpegRunner();
  const probe: NonNullable<MediaServiceDeps['probeManifest']> =
    deps.probeManifest ??
    ((url, kind, options) =>
      probeHeadlessMedia(url, kind, {
        ...options,
        fetcher: deps.fetcher,
        allowPrivateHosts: deps.allowPrivateHosts,
      }));
  const resolvePlan: NonNullable<MediaServiceDeps['resolvePlan']> =
    deps.resolvePlan ??
    ((url, kind, options) =>
      resolveHeadlessPlan(url, kind, {
        ...options,
        fetcher: deps.fetcher,
        allowPrivateHosts: deps.allowPrivateHosts,
      }));
  const persist = (): void => {
    if (!deps.taskStore) {
      return;
    }
    void deps.taskStore
      .save([...tasks.values()].map(toPersistedTask))
      .catch(() => undefined);
  };
  const cleanupTemp = (task: RuntimeTask): void => {
    if (!task.tempDir) {
      return;
    }
    const tempDir = task.tempDir;
    task.tempDir = undefined;
    void fs.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
  };
  const removeOutput = async (task: RuntimeTask): Promise<void> => {
    await fs.rm(task.outputPath, { force: true }).catch(() => undefined);
  };
  const requireFfmpeg = (): string => {
    if (!ffmpeg.path) {
      throw new MediaError(
        503,
        'MEDIA_FFMPEG_MISSING',
        'FFmpeg 不可用，请设置 YUNA_FFMPEG_PATH 或安装到 PATH',
        'media-ffmpeg',
      );
    }
    return ffmpeg.path;
  };
  const context: RunTaskContext = {
    limits,
    engine,
    ffmpegRunner,
    requireFfmpeg,
    resolvePlan,
    persist,
    now,
    onFinished: deps.onFinished,
    snapshot: snapshotTask,
    cleanupTemp,
    removeOutput,
  };
  const startRun = (task: RuntimeTask): void => {
    if (task.runner) {
      return;
    }
    /** 运行句柄容器 */
    const holder: { runner?: Promise<void> } = {};
    holder.runner = runMediaTask(context, task).finally(() => {
      if (task.runner === holder.runner) {
        task.runner = undefined;
      }
    });
    task.runner = holder.runner;
  };
  const state: TaskControlState = {
    tasks,
    reserved,
    now,
    persist,
    cleanupTemp,
    removeOutput,
    startRun,
    onFinished: deps.onFinished,
  };
  if (deps.taskStore && tasks.size > 0) {
    persist();
  }

  return {
    async create(input: MediaCreateInput): Promise<MediaTask> {
      const kind = resolveMediaKind(input);
      const url = await assertSafeMediaUrl(input.url, {
        allowPrivateHosts: deps.allowPrivateHosts,
        resolveHost: deps.resolveHost,
      });
      requireFfmpeg();
      const dir = await ensureDirectory(deps.directoryPolicy, input.dir);
      const normalizedUrl = url.toString();
      const duplicate = [...tasks.values()].find(
        (task) =>
          !isTerminalStatus(task.status) &&
          task.url === normalizedUrl &&
          task.dir === dir,
      );
      if (duplicate) {
        throw new MediaError(
          409,
          'MEDIA_DUPLICATE',
          '相同媒体任务已存在',
          'media-invalid-request',
        );
      }
      const headers = buildMediaHeaders({ ...input, url: normalizedUrl });
      let summary: MediaProbeSummary;
      try {
        summary = await probe(normalizedUrl, kind, { headers, limits });
      } catch (error) {
        throw toMediaError(error, '媒体探测失败', 'media-network');
      }
      if (summary.drm) {
        throw new MediaError(
          400,
          'MEDIA_DRM_PROTECTED',
          '不支持 DRM 保护的媒体资源',
          'media-protected',
        );
      }
      if (summary.live) {
        throw new MediaError(
          400,
          'MEDIA_UNSUPPORTED',
          '暂不支持直播媒体清单',
          'media-unsupported',
        );
      }
      if (summary.segmentCount > limits.maxSegments) {
        throw new MediaError(
          400,
          'MEDIA_LIMIT',
          '媒体分片数量超出限制',
          'media-limit',
        );
      }
      const filename = resolveOutputFilename(input.filename, url.toString());
      const outputPath = resolveOutputPath(dir, filename, reserved);
      reserved.add(outputPath);
      const task = createRuntimeTask(
        input,
        kind,
        normalizedUrl,
        dir,
        outputPath,
        summary,
        now,
      );
      tasks.set(task.id, task);
      persist();
      startRun(task);
      return snapshotTask(task);
    },

    list(query: MediaTaskQuery = {}): MediaTask[] {
      const status = query.status ?? 'all';
      const offset = Math.max(0, Math.trunc(query.offset ?? 0));
      const limit = Math.min(1000, Math.max(1, Math.trunc(query.limit ?? 100)));
      return [...tasks.values()]
        .filter((task) => status === 'all' || task.status === status)
        .sort((left, right) => right.createdAt - left.createdAt)
        .slice(offset, offset + limit)
        .map(snapshotTask);
    },

    get(id: string): MediaTask | undefined {
      const task = tasks.get(id);
      return task ? snapshotTask(task) : undefined;
    },

    pause: (id) => pauseMediaTask(state, id),
    resume: (id) => resumeMediaTask(state, id),
    cancel: (id) => cancelMediaTask(state, id),
    retry: (id) => retryMediaTask(state, id),
    clearFinished: () => clearFinishedMediaTasks(state),
    waitForCompletion: (id) => waitForMediaCompletion(state, id),
    dispose: () => disposeMediaTasks(state),

    ffmpegStatus(): MediaFfmpegStatus {
      return {
        available: Boolean(ffmpeg.path),
        path: ffmpeg.path ?? '',
        source: ffmpeg.source,
      };
    },
  };
};
