import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ChildProcess } from 'node:child_process';
import { MEDIA_TEMP_PREFIX } from '../mediaDownload/constants';
import type {
  MediaDownloadLimits,
  MediaDownloadPlan,
} from '../mediaDownload/types';
import {
  applyMediaProgress,
  collectSafeHeaders,
  formatMediaByteRate,
  isTerminal,
} from './mediaDownloadModel';
import type { RuntimeTask } from './mediaRuntimeTask';
import { runSegmentTask } from './mediaSegmentTask';
import type {
  MediaSegmentEngine,
  SegmentPollScheduler,
} from './mediaSegmentEngine';
import type {
  MediaDownloadRequest,
  MediaDownloadStatus,
  MediaSpawn,
} from './mediaDownloadTypes';

/** 分段启动上下文 */
export interface SegmentLaunchContext {
  /** 任务 */
  task: RuntimeTask;
  /** 进程创建函数 */
  spawnProcess: MediaSpawn;
  /** FFmpeg 路径解析 */
  resolveFfmpeg: () => { ffmpegPath: string; ffmpegEnv: NodeJS.ProcessEnv };
  /** 子进程映射 */
  children: Map<string, ChildProcess>;
  /** 计划解析器 */
  resolvePlan: (
    request: MediaDownloadRequest,
    kind: 'hls' | 'dash',
  ) => Promise<MediaDownloadPlan>;
  /** 分片限制 */
  segmentLimits: Pick<
    MediaDownloadLimits,
    'concurrentSegments' | 'segmentRetries' | 'keyBytes'
  >;
  /** 轮询调度器 */
  segmentPollScheduler: SegmentPollScheduler;
  /** 时间源 */
  now: () => number;
  /** 持久化 */
  persist: () => void;
  /** 结束任务 */
  finish: (
    task: RuntimeTask,
    status: MediaDownloadStatus,
    error?: string,
  ) => void;
  /** 清理临时资源 */
  cleanupTask: (task: RuntimeTask) => void;
  /** 回退 FFmpeg 直连下载 */
  launchFfmpeg: (task: RuntimeTask, audioFallback: boolean) => void;
}

/**
 * 启动分段下载任务
 * @param context 启动上下文
 * @param engine 分片引擎
 */
export const launchSegments = (
  context: SegmentLaunchContext,
  engine: MediaSegmentEngine,
): void => {
  const { task, finish, persist } = context;
  task.generation += 1;
  const generation = task.generation;
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), MEDIA_TEMP_PREFIX));
  task.tempDir = tempDir;
  task.segmentDownloaders = [];
  task.segmentPhase = 'downloading';
  task.status = 'downloading';
  task.error = '';
  task.speed = '';
  persist();

  const active = (): boolean =>
    task.generation === generation && !isTerminal(task.status);
  let speedAt = context.now();
  let speedBytes = 0;
  let planResolved = false;

  void (async () => {
    try {
      const plan = await context.resolvePlan(task.request, task.kind);
      if (!active()) {
        return;
      }
      planResolved = true;
      if (task.durationMs <= 0 && plan.durationMs) {
        task.durationMs = plan.durationMs;
      }
      await runSegmentTask({
        headers: {
          ...collectSafeHeaders(task.request),
          ...(task.request.referrer ? { referer: task.request.referrer } : {}),
          ...(task.request.userAgent
            ? { 'user-agent': task.request.userAgent }
            : {}),
        },
        plan,
        engine,
        tempDir,
        partPath: task.partPath,
        kind: task.kind,
        concurrency: context.segmentLimits.concurrentSegments,
        retries: context.segmentLimits.segmentRetries,
        keyBytes: context.segmentLimits.keyBytes,
        pollScheduler: context.segmentPollScheduler,
        spawnProcess: context.spawnProcess,
        resolveFfmpeg: context.resolveFfmpeg,
        isActive: active,
        onDownloaders: (downloaders) => {
          task.segmentDownloaders = downloaders;
        },
        onProgress: (progress) => {
          if (!active()) {
            return;
          }
          task.downloadedBytes = progress.downloadedBytes;
          task.segmentsTotal = progress.totalParts;
          task.segmentsCompleted = progress.completedParts;
          task.progressPercent = Math.round(progress.fraction * 100);
          task.progress = `${task.progressPercent}%`;
          task.processedMs =
            task.durationMs > 0
              ? Math.round(task.durationMs * progress.fraction)
              : task.processedMs;
          const timestamp = context.now();
          if (timestamp - speedAt >= 500) {
            task.speed = formatMediaByteRate(
              ((progress.downloadedBytes - speedBytes) * 1000) /
                Math.max(1, timestamp - speedAt),
            );
            speedAt = timestamp;
            speedBytes = progress.downloadedBytes;
          }
        },
        onPhase: (phase) => {
          if (active()) {
            task.segmentPhase = phase;
          }
        },
        onMuxChild: (child) => {
          task.child = child;
          if (child) {
            context.children.set(task.id, child);
          } else {
            context.children.delete(task.id);
          }
        },
        onMuxProgress: (line) => {
          if (active()) {
            applyMediaProgress(task, line);
          }
        },
      });
      if (active()) {
        finish(task, 'completed');
      }
    } catch (error) {
      if (!active()) {
        return;
      }
      if (!planResolved) {
        context.cleanupTask(task);
        task.generation += 1;
        context.launchFfmpeg(task, false);
        return;
      }
      finish(
        task,
        'failed',
        error instanceof Error ? error.message : '媒体分段下载失败',
      );
    }
  })();
};
