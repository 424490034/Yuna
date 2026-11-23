import type { TaskDto } from '../types';
import {
  buildTaskTerminalNotification,
  type TaskTerminalNotification,
} from '../../notice/policy';
import type { MediaTask } from './types';

/** 媒体终态落库依赖 */
export interface MediaTerminalDeps {
  /** 写入历史记录 */
  recordHistory(task: TaskDto): Promise<void>;
  /** 发送终态通知 */
  emitNotification(notice: TaskTerminalNotification): Promise<unknown>;
}

/**
 * 将已结束媒体任务转换为历史任务快照，取消状态返回 null
 * @param task 媒体任务
 * @returns 历史任务快照
 */
export const toMediaHistoryTask = (task: MediaTask): TaskDto | null => {
  if (task.status !== 'completed' && task.status !== 'failed') {
    return null;
  }
  const failed = task.status === 'failed';
  return {
    gid: `media:${task.id}`,
    status: failed ? 'error' : 'complete',
    name: task.filename,
    dir: task.dir,
    totalLength: task.totalBytes,
    completedLength: task.downloadedBytes,
    downloadSpeed: 0,
    uploadSpeed: 0,
    progress: task.progress,
    connections: 0,
    isBt: false,
    errorCode: failed ? task.failureReason ?? 'MEDIA_TASK_FAILED' : '',
    errorMessage: failed ? task.error : '',
    files: task.outputPath
      ? [
          {
            index: 1,
            path: task.outputPath,
            length: task.totalBytes,
            completedLength: task.downloadedBytes,
            selected: true,
            uris: task.url ? [task.url] : [],
          },
        ]
      : [],
  };
};

/**
 * 处理媒体终态：先写入历史，成功后再发送通知
 * @param deps 落库依赖
 * @param task 媒体任务
 */
export const persistMediaTerminal = async (
  deps: MediaTerminalDeps,
  task: MediaTask,
): Promise<void> => {
  const dto = toMediaHistoryTask(task);
  if (!dto) {
    return;
  }
  await deps.recordHistory(dto);
  const notice = buildTaskTerminalNotification(dto);
  if (notice) {
    await deps.emitNotification(notice);
  }
};
