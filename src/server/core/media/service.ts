import fs from 'node:fs/promises';
import type { Principal } from '../../auth/principal';
import { canAccessMediaTask, filterAccessibleMediaTasks } from './access';
import { createMediaTask } from './createTask';
import { isTerminalStatus, MediaError } from './errors';
import { createProcessFfmpegRunner, resolveHeadlessFfmpegPath } from './ffmpeg';
import { mergeMediaLimits } from './limits';
import { listTaskMergeSegments, mergeTaskSegments } from './manualMerge';
import { probeHeadlessMedia, resolveHeadlessPlan } from './probe';
import { recoverInterruptedMediaTasks } from './recovery';
import { runMediaTask, type RunTaskContext } from './runTask';
import { logInfo, logWarn } from '../../logger';
import {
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
  MediaManualMergeInput,
  MediaManualMergeResult,
  MediaManualMergeSegment,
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

  if (deps.recoverInterrupted !== false && tasks.size > 0) {
    void recoverInterruptedMediaTasks({
      tasks,
      now,
      persist,
      cleanupTemp,
      removeOutput,
      startRun,
    })
      .then((result) => {
        if (result.resumed > 0 || result.paused > 0 || result.failed > 0) {
          logInfo(
            `媒体任务恢复：重新排队 ${result.resumed}，保持暂停 ${result.paused}，失败 ${result.failed}`,
          );
        }
      })
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        logWarn(`媒体任务恢复失败：${message}`);
      });
  }

  const createContext = {
    tasks,
    reserved,
    now,
    limits,
    directoryPolicy: deps.directoryPolicy,
    probe,
    requireFfmpeg,
    persist,
    startRun,
    allowPrivateHosts: deps.allowPrivateHosts,
    resolveHost: deps.resolveHost,
  };

  // 获取可访问任务或抛出不存在错误
  const requireTask = (id: string, principal?: Principal): RuntimeTask => {
    const task = tasks.get(id);
    if (!task || !canAccessMediaTask(task, principal)) {
      throw new MediaError(404, 'MEDIA_TASK_NOT_FOUND', '媒体任务不存在');
    }
    return task;
  };

  return {
    create: (input: MediaCreateInput, principal?: Principal) =>
      createMediaTask(createContext, input, principal),

    list(
      query: MediaTaskQuery = {},
      principal?: Principal,
    ): MediaTask[] {
      const status = query.status ?? 'all';
      const offset = Math.max(0, Math.trunc(query.offset ?? 0));
      const limit = Math.min(1000, Math.max(1, Math.trunc(query.limit ?? 100)));
      return filterAccessibleMediaTasks(
        [...tasks.values()],
        principal,
      )
        .filter((task) => status === 'all' || task.status === status)
        .sort((left, right) => right.createdAt - left.createdAt)
        .slice(offset, offset + limit)
        .map(snapshotTask);
    },

    get(id: string, principal?: Principal): MediaTask | undefined {
      const task = tasks.get(id);
      if (!task || !canAccessMediaTask(task, principal)) {
        return undefined;
      }
      return snapshotTask(task);
    },

    pause: (id, principal) => pauseMediaTask(state, id, principal),
    resume: (id, principal) => resumeMediaTask(state, id, principal),
    cancel: (id, principal) => cancelMediaTask(state, id, principal),
    retry: (id, principal) => retryMediaTask(state, id, principal),
    clearFinished: (principal) => clearFinishedMediaTasks(state, principal),
    waitForCompletion: (id, principal) =>
      waitForMediaCompletion(state, id, principal),
    dispose: async (): Promise<void> => {
      const runners = [...tasks.values()]
        .map((task) => task.runner)
        .filter((runner): runner is Promise<void> => Boolean(runner));
      disposeMediaTasks(state);
      await Promise.allSettled(runners);
      await deps.taskStore?.flush?.();
    },
    flush: async (): Promise<void> => {
      await deps.taskStore?.flush?.();
    },

    listMergeSegments(
      id: string,
      principal?: Principal,
    ): Promise<MediaManualMergeSegment[]> {
      return listTaskMergeSegments(requireTask(id, principal));
    },

    async mergeSegments(
      id: string,
      input: MediaManualMergeInput,
      principal?: Principal,
    ): Promise<MediaManualMergeResult> {
      const task = requireTask(id, principal);
      const result = await mergeTaskSegments({
        task,
        input,
        reserved,
        ...(deps.mergeRunner ? { runner: deps.mergeRunner } : {}),
      });
      reserved.add(result.outputPath);
      return result;
    },

    ffmpegStatus(): MediaFfmpegStatus {
      return {
        available: Boolean(ffmpeg.path),
        path: ffmpeg.path ?? '',
        source: ffmpeg.source,
      };
    },

    listActiveTempDirs(): string[] {
      const dirs: string[] = [];
      for (const task of tasks.values()) {
        if (task.tempDir && !isTerminalStatus(task.status)) {
          dirs.push(task.tempDir);
        }
      }
      return dirs;
    },
  };
};
