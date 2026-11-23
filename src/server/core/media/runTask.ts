import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { isMediaError, MediaError, toMediaError } from './errors';
import { buildHeadlessMergeArgs } from './ffmpeg';
import { buildMediaHeaders } from './request';
import type { RuntimeTask } from './runtime';
import { downloadTrack, type SegmentProgressState } from './segmentDownload';
import { MEDIA_TEMP_PREFIX } from './types';
import type {
  MediaDownloadKind,
  MediaDownloadPlan,
  MediaFfmpegRunner,
  MediaLimits,
  MediaSegmentEngine,
  MediaTask,
} from './types';

/** 任务运行上下文 */
export interface RunTaskContext {
  /** 下载限制 */
  limits: MediaLimits;
  /** 分段引擎 */
  engine: MediaSegmentEngine;
  /** FFmpeg 执行器 */
  ffmpegRunner: MediaFfmpegRunner;
  /** 获取 FFmpeg 路径 */
  requireFfmpeg: () => string;
  /** 解析分片计划 */
  resolvePlan: (
    url: string,
    kind: MediaDownloadKind,
    options: { headers: Record<string, string>; limits: MediaLimits },
  ) => Promise<MediaDownloadPlan>;
  /** 持久化 */
  persist: () => void;
  /** 时间源 */
  now: () => number;
  /** 完成回调 */
  onFinished?: (task: MediaTask) => void;
  /** 任务视图 */
  snapshot: (task: RuntimeTask) => MediaTask;
  /** 清理临时目录 */
  cleanupTemp: (task: RuntimeTask) => void;
  /** 删除输出文件 */
  removeOutput: (task: RuntimeTask) => Promise<void>;
}

/**
 * 执行媒体任务
 * @param context 运行上下文
 * @param task 运行时任务
 */
export const runMediaTask = async (
  context: RunTaskContext,
  task: RuntimeTask,
): Promise<void> => {
  const generation = task.generation;
  const controller = new AbortController();
  task.controller = controller;
  task.status = 'downloading';
  task.pauseRequested = false;
  task.error = '';
  task.updatedAt = context.now();
  context.persist();
  try {
    const headers = buildMediaHeaders(task.input);
    const plan = await context.resolvePlan(task.url, task.kind, {
      headers,
      limits: context.limits,
    });
    if (generation !== task.generation) return;
    const total = plan.tracks.reduce(
      (sum, track) => sum + track.segments.length,
      0,
    );
    if (total > context.limits.maxSegments) {
      throw new MediaError(
        400,
        'MEDIA_LIMIT',
        '媒体分片数量超出限制',
        'media-limit',
      );
    }
    task.segmentsTotal = total;
    task.durationMs = plan.durationMs ?? task.durationMs;
    task.totalBytes = plan.estimatedBytes ?? task.totalBytes;
    task.updatedAt = context.now();
    context.persist();

    const tempDir =
      task.tempDir ??
      (await fs.mkdtemp(path.join(os.tmpdir(), MEDIA_TEMP_PREFIX)));
    task.tempDir = tempDir;
    const state: SegmentProgressState = {
      downloadedBytes: task.downloadedBytes,
      segmentsCompleted: task.segmentsCompleted,
      segmentsTotal: total,
    };
    const trackPaths: string[] = [];
    for (let index = 0; index < plan.tracks.length; index += 1) {
      const trackPath = await downloadTrack({
        track: plan.tracks[index],
        trackIndex: index,
        tempDir,
        engine: context.engine,
        headers,
        limits: context.limits,
        signal: controller.signal,
        state,
        onProgress: () => {
          task.downloadedBytes = state.downloadedBytes;
          task.segmentsCompleted = state.segmentsCompleted;
          task.progress =
            total > 0
              ? Math.min(99, Math.floor((state.segmentsCompleted / total) * 100))
              : 0;
          task.updatedAt = context.now();
        },
      });
      if (generation !== task.generation) return;
      trackPaths.push(trackPath);
    }

    task.status = 'merging';
    task.progress = 99;
    task.updatedAt = context.now();
    context.persist();
    const binaryPath = context.requireFfmpeg();
    const args = buildHeadlessMergeArgs({
      trackPaths,
      outputPath: task.outputPath,
      kind: task.kind,
    });
    const result = await context.ffmpegRunner.run(args, {
      binaryPath,
      timeoutMs: context.limits.muxTimeoutMs,
      signal: controller.signal,
    });
    if (generation !== task.generation) return;
    if (result.code !== 0) {
      throw new MediaError(
        500,
        'MEDIA_FFMPEG_FAILED',
        `FFmpeg 合并失败：${result.stderr.trim().slice(-300)}`,
        'media-ffmpeg',
      );
    }
    if (!existsSync(task.outputPath)) {
      throw new MediaError(
        500,
        'MEDIA_FFMPEG_FAILED',
        'FFmpeg 未生成输出文件',
        'media-ffmpeg',
      );
    }
    task.status = 'completed';
    task.progress = 100;
    task.completedAt = context.now();
    task.updatedAt = task.completedAt;
    context.cleanupTemp(task);
    context.persist();
    context.onFinished?.(context.snapshot(task));
  } catch (error) {
    if (generation !== task.generation) {
      return;
    }
    if (task.pauseRequested) {
      task.status = 'paused';
      task.updatedAt = context.now();
      context.persist();
      return;
    }
    if (controller.signal.aborted) {
      return;
    }
    const mediaError = toMediaError(error, '媒体下载失败', 'media-network');
    task.status = 'failed';
    task.error = mediaError.message;
    task.failureReason =
      (isMediaError(mediaError) && mediaError.reason) || 'media-network';
    task.updatedAt = context.now();
    task.completedAt = task.updatedAt;
    context.cleanupTemp(task);
    await context.removeOutput(task);
    context.persist();
    context.onFinished?.(context.snapshot(task));
  } finally {
    if (task.controller === controller) {
      task.controller = undefined;
    }
  }
};
