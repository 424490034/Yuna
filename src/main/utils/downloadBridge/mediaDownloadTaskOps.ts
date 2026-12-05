import fs from 'node:fs';
import type { ChildProcess } from 'node:child_process';
import { isTerminal } from './mediaDownloadModel';
import { launchFfmpeg } from './mediaFfmpegLaunch';
import { launchSegments } from './mediaSegmentLaunch';
import type { RuntimeTask } from './mediaRuntimeTask';
import type {
  MediaSegmentEngine,
  SegmentPollScheduler,
} from './mediaSegmentEngine';
import type {
  MediaDownloadPlan,
  MediaDownloadLimits,
} from '../mediaDownload/types';
import type {
  MediaDownloadRequest,
  MediaDownloadStatus,
  MediaSpawn,
} from './mediaDownloadTypes';

export type { RuntimeTask } from './mediaRuntimeTask';
export { snapshotTask, toPersistedTask } from './mediaTaskSnapshot';

/** 任务操作上下文 */
export interface TaskOpsContext {
  /** 时间源 */
  now: () => number;
  /** FFmpeg 路径解析 */
  resolveFfmpeg: () => { ffmpegPath: string; ffmpegEnv: NodeJS.ProcessEnv };
  /** 进程创建函数 */
  spawnProcess: MediaSpawn;
  /** 子进程映射 */
  children: Map<string, ChildProcess>;
  /** 释放路径预留 */
  releaseReservation: (task: RuntimeTask) => void;
  /** 任务开始下载回调 */
  onStarted?: (task: RuntimeTask) => void;
  /** 任务结束回调 */
  onFinished?: (task: RuntimeTask) => void;
  /** 持久化任务状态 */
  persist: () => void;
  /** 启动队首任务 */
  drainQueue: () => void;
  /** 分段下载引擎工厂 */
  createSegmentEngine?: () => MediaSegmentEngine | null;
  /** 分段计划解析器 */
  resolvePlan?: (
    request: MediaDownloadRequest,
    kind: 'hls' | 'dash',
  ) => Promise<MediaDownloadPlan>;
  /** 分片轮询调度器 */
  segmentPollScheduler: SegmentPollScheduler;
  /** 分片限制 */
  segmentLimits: Pick<
    MediaDownloadLimits,
    'concurrentSegments' | 'segmentRetries' | 'keyBytes'
  >;
}

/** 任务操作 */
export interface TaskOps {
  /** 结束任务 */
  finish: (
    task: RuntimeTask,
    status: MediaDownloadStatus,
    error?: string,
  ) => void;
  /** 启动下载 */
  launch: (task: RuntimeTask, audioFallback: boolean) => void;
  /** 暂停任务 */
  pause: (task: RuntimeTask) => Promise<boolean>;
  /** 恢复任务 */
  resume: (task: RuntimeTask) => Promise<boolean>;
}

/**
 * 创建任务操作
 * @param context 上下文
 * @returns 任务操作
 */
export const createTaskOps = (context: TaskOpsContext): TaskOps => {
  const {
    now,
    resolveFfmpeg,
    spawnProcess,
    children,
    releaseReservation,
    onStarted,
    onFinished,
    persist,
    drainQueue,
  } = context;

  /**
   * 清理临时资源
   * @param task 任务
   */
  const cleanupTask = (task: RuntimeTask): void => {
    task.segmentDownloaders?.forEach((downloader) => {
      void downloader.cancel();
    });
    task.segmentDownloaders = undefined;
    fs.rmSync(task.partPath, { force: true });
    if (task.tempDir) {
      fs.rmSync(task.tempDir, { recursive: true, force: true });
      task.tempDir = undefined;
    }
  };

  /**
   * 结束任务
   * @param task 任务
   * @param status 状态
   * @param error 错误
   */
  const finish = (
    task: RuntimeTask,
    status: MediaDownloadStatus,
    error = '',
  ): void => {
    if (isTerminal(task.status)) {
      return;
    }
    task.status = status;
    task.error = error;
    task.finishedAt = now();
    task.child = undefined;
    children.delete(task.id);
    if (status === 'completed') {
      task.progressPercent = 100;
      try {
        fs.renameSync(task.partPath, task.outputPath);
      } catch (renameError) {
        task.status = 'failed';
        task.error =
          renameError instanceof Error ? renameError.message : '输出文件保存失败';
        cleanupTask(task);
      }
      if (task.status === 'completed' && task.tempDir) {
        fs.rmSync(task.tempDir, { recursive: true, force: true });
        task.tempDir = undefined;
      }
    } else {
      cleanupTask(task);
    }
    releaseReservation(task);
    persist();
    onFinished?.(task);
    drainQueue();
  };

  /**
   * 启动下载
   * @param task 任务
   * @param audioFallback 是否仅回退音频编码
   */
  const launch = (task: RuntimeTask, audioFallback: boolean): void => {
    try {
      const engine = context.createSegmentEngine?.() ?? null;
      if (engine && context.resolvePlan) {
        launchSegments(
          {
            task,
            spawnProcess,
            resolveFfmpeg,
            children,
            resolvePlan: context.resolvePlan,
            segmentLimits: context.segmentLimits,
            segmentPollScheduler: context.segmentPollScheduler,
            now,
            persist,
            finish,
            cleanupTask,
            launchFfmpeg: (target, fallback) =>
              launchFfmpeg(
                {
                  task: target,
                  spawnProcess,
                  resolveFfmpeg,
                  children,
                  persist,
                  finish,
                },
                fallback,
              ),
          },
          engine,
        );
      } else {
        launchFfmpeg(
          { task, spawnProcess, resolveFfmpeg, children, persist, finish },
          audioFallback,
        );
      }
    } catch (error) {
      // 启动同步异常时任务直接置为失败并发出结束通知，异常不再向调用方冒泡
      console.warn(
        '[mediaDownload] 任务启动失败:',
        error instanceof Error ? error : String(error),
      );
      finish(
        task,
        'failed',
        error instanceof Error ? error.message : '媒体下载启动失败',
      );
      return;
    }
    // 仅在任务首次进入下载状态时触发开始通知，重试不再重复触发
    if (task.status === 'downloading' && !task.startedNotified) {
      task.startedNotified = true;
      onStarted?.(task);
    }
  };

  /**
   * 暂停分段任务
   * @param task 任务
   * @returns 是否已暂停
   */
  const pause = async (task: RuntimeTask): Promise<boolean> => {
    const downloaders = task.segmentDownloaders ?? [];
    if (
      task.status !== 'downloading' ||
      task.segmentPhase !== 'downloading' ||
      downloaders.length === 0
    ) {
      return false;
    }
    const results = await Promise.all(
      downloaders.map((downloader) => downloader.pause()),
    );
    if (!results.some(Boolean)) {
      return false;
    }
    task.status = 'paused';
    task.speed = '';
    persist();
    return true;
  };

  /**
   * 恢复分段任务
   * @param task 任务
   * @returns 是否已恢复
   */
  const resume = async (task: RuntimeTask): Promise<boolean> => {
    if (task.status !== 'paused') {
      return false;
    }
    const downloaders = task.segmentDownloaders ?? [];
    const results = await Promise.all(
      downloaders.map((downloader) => downloader.resume()),
    );
    if (!results.some(Boolean)) {
      return false;
    }
    task.status = 'downloading';
    persist();
    return true;
  };

  return { finish, launch, pause, resume };
};
