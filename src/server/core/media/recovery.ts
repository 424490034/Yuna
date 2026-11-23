import type { RuntimeTask } from './runtime';

/** 媒体任务恢复上下文 */
export interface MediaRecoveryContext {
  /** 任务映射 */
  tasks: Map<string, RuntimeTask>;
  /** 时间源 */
  now: () => number;
  /** 持久化 */
  persist: () => void;
  /** 清理临时目录 */
  cleanupTemp: (task: RuntimeTask) => void;
  /** 删除输出文件 */
  removeOutput: (task: RuntimeTask) => Promise<void>;
  /** 启动任务 */
  startRun: (task: RuntimeTask) => void;
}

/** 媒体任务恢复结果 */
export interface MediaRecoveryResult {
  /** 已重新排队数量 */
  resumed: number;
  /** 保持暂停数量 */
  paused: number;
  /** 恢复失败数量 */
  failed: number;
  /** 跳过数量 */
  skipped: number;
}

/**
 * 重置恢复任务的进度与输出，保证分片状态与输出文件一致
 * @param context 恢复上下文
 * @param task 待恢复任务
 */
const resetRecoveredTask = async (
  context: MediaRecoveryContext,
  task: RuntimeTask,
): Promise<void> => {
  context.cleanupTemp(task);
  await context.removeOutput(task);
  task.generation += 1;
  task.controller?.abort();
  task.controller = undefined;
  task.runner = undefined;
  task.status = 'queued';
  task.pauseRequested = false;
  task.progress = 0;
  task.downloadedBytes = 0;
  task.totalBytes = 0;
  task.segmentsTotal = 0;
  task.segmentsCompleted = 0;
  task.error = '';
  task.interrupted = false;
  task.completedAt = 0;
  task.updatedAt = context.now();
  delete task.failureReason;
  context.persist();
  context.startRun(task);
};

/**
 * 恢复服务重启中断的媒体任务
 * 仅恢复下载中/合并中被中断的任务，已结束与用户暂停任务保持不变
 * @param context 恢复上下文
 * @returns 恢复结果
 */
export const recoverInterruptedMediaTasks = async (
  context: MediaRecoveryContext,
): Promise<MediaRecoveryResult> => {
  const result: MediaRecoveryResult = {
    resumed: 0,
    paused: 0,
    failed: 0,
    skipped: 0,
  };
  for (const task of context.tasks.values()) {
    if (!task.interrupted) {
      result.skipped += 1;
      continue;
    }
    if (task.failureReason !== 'media-interrupted') {
      result.paused += 1;
      continue;
    }
    try {
      await resetRecoveredTask(context, task);
      result.resumed += 1;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      task.status = 'failed';
      task.error = `媒体任务恢复失败：${message}`;
      task.failureReason = 'media-interrupted';
      task.interrupted = true;
      task.updatedAt = context.now();
      context.persist();
      result.failed += 1;
    }
  }
  return result;
};
