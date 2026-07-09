import { randomUUID } from 'crypto';

import type {
  EdgeFaviconBatchRefreshResponse,
  FaviconBatchTaskStatus,
} from '../../../types/edge/faviconCache';

import { FaviconEventEmitter } from './faviconEventEmitter';
import { FAVICON_BATCH_REFRESH_LIMIT } from './faviconConstants';
import { FaviconTaskQueue } from './faviconTaskQueue';

// info 批量任务状态记录(内存 Map,进程重启后清空)
const batchTaskMap = new Map<string, FaviconBatchTaskStatus>();

// info 批量任务延迟清理 timer(便于模块卸载时清理)
const batchCleanupTimers = new Map<string, NodeJS.Timeout>();

// info 进度事件 debounce timer(避免事件风暴)
const progressEmitTimers = new Map<string, NodeJS.Timeout>();

// info 进度事件 debounce 间隔(毫秒)
const PROGRESS_EMIT_DEBOUNCE_MS = 200;

// info 调度进度事件推送(debounce)
const scheduleProgressEmit = (batchTaskId: string): void => {
  const existing = progressEmitTimers.get(batchTaskId);
  if (existing) {
    return;
  }

  const timer = setTimeout(() => {
    progressEmitTimers.delete(batchTaskId);

    const status = batchTaskMap.get(batchTaskId);
    if (!status || status.status !== 'running') {
      return;
    }

    FaviconEventEmitter.emitBatchProgress({
      taskId: batchTaskId,
      processed: status.processed,
      total: status.total,
      successCount: status.successCount,
      failedCount: status.failedCount,
      currentUrl: status.currentUrl,
    });
  }, PROGRESS_EMIT_DEBOUNCE_MS);

  progressEmitTimers.set(batchTaskId, timer);
};

// info 完成批量任务
const finishBatchTask = (taskId: string): void => {
  const status = batchTaskMap.get(taskId);
  if (!status) {
    return;
  }

  // info 取消该任务相关的 debounce timer
  const progressTimer = progressEmitTimers.get(taskId);
  if (progressTimer) {
    clearTimeout(progressTimer);
    progressEmitTimers.delete(taskId);
  }

  status.status = 'done';
  status.finishedAt = Date.now();

  FaviconEventEmitter.emitBatchDone({
    taskId,
    successCount: status.successCount,
    failedCount: status.failedCount,
    durationMs: status.finishedAt - status.startedAt,
  });

  // info 5 分钟后清理状态记录(保存 timer 引用以便卸载时清理)
  const cleanupTimer = setTimeout(() => {
    batchTaskMap.delete(taskId);
    batchCleanupTimers.delete(taskId);
  }, 5 * 60 * 1000);
  batchCleanupTimers.set(taskId, cleanupTimer);
};

// info 推进批量任务进度(成功/失败均计入 processed)
export const advanceBatchProgress = (batchTaskId: string, currentUrl: string, success: boolean): void => {
  const status = batchTaskMap.get(batchTaskId);
  if (!status || status.status !== 'running') {
    return;
  }

  status.processed += 1;
  if (success) {
    status.successCount += 1;
  } else {
    status.failedCount += 1;
  }
  status.currentUrl = currentUrl;

  // info debounce 推送进度事件,避免事件风暴
  scheduleProgressEmit(batchTaskId);

  // info 全部处理完成,触发完成事件
  if (status.processed >= status.total) {
    finishBatchTask(batchTaskId);
  }
};

// info 触发批量抓取
export const startBatchRefresh = (params: {
  pageUrls: string[];
  force?: boolean;
}): EdgeFaviconBatchRefreshResponse => {
  const urls = params.pageUrls.slice(0, FAVICON_BATCH_REFRESH_LIMIT);
  const taskId = `favicon-batch-${randomUUID()}`;
  const now = Date.now();

  const batchStatus: FaviconBatchTaskStatus = {
    taskId,
    total: urls.length,
    processed: 0,
    successCount: 0,
    failedCount: 0,
    status: 'running',
    startedAt: now,
  };

  batchTaskMap.set(taskId, batchStatus);

  // info 统计实际入队数(同步累加,避免 Promise.all 失败丢失计数)
  let queuedCount = 0;
  const skippedCount = 0;

  // info 异步入队所有 URL(不阻塞响应)
  urls.forEach((pageUrl) => {
    FaviconTaskQueue.add({
      pageUrl,
      force: params.force,
      priority: 'high',
      batchTaskId: taskId,
    })
      .then((addResult) => {
        if (!addResult.queued || addResult.duplicate) {
          // info 队列已满或重复,直接计入失败
          advanceBatchProgress(taskId, pageUrl, false);
        }
      })
      .catch(() => {
        advanceBatchProgress(taskId, pageUrl, false);
      });

    queuedCount += 1;
  });

  // info 处理空数组边缘情况(没有任务入队,直接完成)
  if (urls.length === 0) {
    finishBatchTask(taskId);
  }

  // info queued 字段语义为入队尝试数(由调用方决定)
  void queuedCount;
  void skippedCount;

  return {
    taskId,
    total: urls.length,
    queued: urls.length,
    skipped: 0,
  };
};

// info 取消批量任务(仅取消该 batch 的待处理任务,不影响其他任务)
export const cancelBatch = (taskId: string): { success: boolean; processedBeforeCancel: number } => {
  const status = batchTaskMap.get(taskId);
  if (!status || status.status !== 'running') {
    return { success: false, processedBeforeCancel: 0 };
  }

  const processedBeforeCancel = status.processed;
  status.status = 'cancelled';
  status.finishedAt = Date.now();

  // info 仅取消属于该 batchTaskId 的待处理任务,不影响其他批量任务和单任务
  FaviconTaskQueue.cancelByBatchTaskId(taskId);

  // info 通知前端任务已结束
  FaviconEventEmitter.emitBatchDone({
    taskId,
    successCount: status.successCount,
    failedCount: status.failedCount,
    durationMs: status.finishedAt - status.startedAt,
  });

  // info 取消后也设置清理 timer(避免 batchTaskMap 内存泄漏)
  const cleanupTimer = setTimeout(() => {
    batchTaskMap.delete(taskId);
    batchCleanupTimers.delete(taskId);
  }, 5 * 60 * 1000);
  batchCleanupTimers.set(taskId, cleanupTimer);

  return { success: true, processedBeforeCancel };
};

// info 停止所有批量相关定时器(应用退出时调用)
export const stopBatchTimers = (): void => {
  batchCleanupTimers.forEach((timer) => clearTimeout(timer));
  batchCleanupTimers.clear();
  progressEmitTimers.forEach((timer) => clearTimeout(timer));
  progressEmitTimers.clear();
};
