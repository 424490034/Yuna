import {
  listMergeSegments,
  MediaMergeError,
  runManualMerge,
  type MediaMergeRunner,
  type MediaMergeSegmentInfo,
} from '../../../main/utils/mediaDownload/manualMerge';
import { MediaError } from './errors';
import type { RuntimeTask } from './runtime';
import type {
  MediaManualMergeInput,
  MediaManualMergeResult,
  MediaTaskStatus,
} from './types';

/** 正在写入文件的任务状态 */
const ACTIVE_MERGE_STATUSES: ReadonlySet<MediaTaskStatus> = new Set([
  'queued',
  'downloading',
  'merging',
]);

/**
 * 校验任务是否允许手动合并
 * @param status 任务状态
 */
export const assertMergeableStatus = (status: MediaTaskStatus): void => {
  if (ACTIVE_MERGE_STATUSES.has(status)) {
    throw new MediaError(
      409,
      'MEDIA_MERGE_ACTIVE',
      '媒体任务正在写入，暂不能手动合并',
      'media-invalid-request',
    );
  }
};

/**
 * 将手动合并错误映射为媒体业务错误
 * @param error 原始异常
 * @returns 媒体业务错误
 */
export const toMediaMergeError = (error: unknown): MediaError => {
  if (error instanceof MediaError) {
    return error;
  }
  if (error instanceof MediaMergeError) {
    return new MediaError(
      error.statusCode,
      error.code,
      error.message,
      error.statusCode >= 500 ? 'media-ffmpeg' : 'media-invalid-request',
    );
  }
  return new MediaError(
    500,
    'MEDIA_MERGE_FAILED',
    error instanceof Error ? error.message : '手动合并失败',
    'media-ffmpeg',
  );
};

/**
 * 读取任务可手动合并的分片
 * @param task 运行时任务
 * @returns 分片列表
 */
export const listTaskMergeSegments = async (
  task: RuntimeTask,
): Promise<MediaMergeSegmentInfo[]> => {
  assertMergeableStatus(task.status);
  try {
    return await listMergeSegments({
      taskDir: task.dir,
      excludePaths: [task.outputPath, `${task.outputPath}.part`],
    });
  } catch (error) {
    throw toMediaMergeError(error);
  }
};

/**
 * 执行任务手动合并
 * @param params 合并参数
 * @returns 合并结果
 */
export const mergeTaskSegments = async (params: {
  /** 运行时任务 */
  task: RuntimeTask;
  /** 合并输入 */
  input: MediaManualMergeInput;
  /** 已预留输出路径 */
  reserved: ReadonlySet<string>;
  /** 合并执行器 */
  runner?: MediaMergeRunner;
}): Promise<MediaManualMergeResult> => {
  const { task, input, reserved, runner } = params;
  assertMergeableStatus(task.status);
  try {
    const result = await runManualMerge({
      taskDir: task.dir,
      segments: input.segments,
      ...(input.filename ? { filename: input.filename } : {}),
      fallbackFilename: task.filename,
      excludePaths: [task.outputPath, `${task.outputPath}.part`],
      reserved,
      ...(runner ? { runner } : {}),
    });
    return { taskId: task.id, ...result };
  } catch (error) {
    throw toMediaMergeError(error);
  }
};
