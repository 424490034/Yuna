import type { Principal } from '../../auth/principal';
import { canAccessMediaTask } from './access';
import {
  canPauseStatus,
  canResumeStatus,
  canRetryStatus,
  isTerminalStatus,
  MediaError,
} from './errors';
import { resolveOutputPath } from './request';
import { snapshotTask, type RuntimeTask } from './runtime';
import type { MediaTask } from './types';
import path from 'node:path';

/** 任务控制上下文 */
export interface TaskControlState {
  /** 任务映射 */
  tasks: Map<string, RuntimeTask>;
  /** 已预留输出路径 */
  reserved: Set<string>;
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
  /** 完成回调 */
  onFinished?: (task: MediaTask) => void;
}

/**
 * 获取可访问任务或抛出不存在错误，越权时不泄漏任务存在性
 * @param state 控制上下文
 * @param id 任务标识
 * @param principal 当前身份
 * @returns 运行时任务
 */
const requireTask = (
  state: TaskControlState,
  id: string,
  principal?: Principal,
): RuntimeTask => {
  const task = state.tasks.get(id);
  if (!task || !canAccessMediaTask(task, principal)) {
    throw new MediaError(404, 'MEDIA_TASK_NOT_FOUND', '媒体任务不存在');
  }
  return task;
};

/**
 * 暂停媒体任务
 * @param state 控制上下文
 * @param id 任务标识
 * @returns 任务视图
 */
export const pauseMediaTask = async (
  state: TaskControlState,
  id: string,
  principal?: Principal,
): Promise<MediaTask> => {
  const task = requireTask(state, id, principal);
  if (!canPauseStatus(task.status)) {
    throw new MediaError(409, 'MEDIA_TASK_CONFLICT', '当前任务状态不可暂停');
  }
  task.pauseRequested = true;
  task.status = 'paused';
  task.updatedAt = state.now();
  state.persist();
  task.controller?.abort();
  return snapshotTask(task);
};

/**
 * 恢复媒体任务
 * @param state 控制上下文
 * @param id 任务标识
 * @returns 任务视图
 */
export const resumeMediaTask = async (
  state: TaskControlState,
  id: string,
  principal?: Principal,
): Promise<MediaTask> => {
  const task = requireTask(state, id, principal);
  if (!canResumeStatus(task.status)) {
    throw new MediaError(409, 'MEDIA_TASK_CONFLICT', '当前任务状态不可恢复');
  }
  if (task.runner) {
    await task.runner.catch(() => undefined);
    task.runner = undefined;
  }
  await state.removeOutput(task);
  task.pauseRequested = false;
  task.status = 'queued';
  task.error = '';
  task.updatedAt = state.now();
  state.persist();
  state.startRun(task);
  return snapshotTask(task);
};

/**
 * 取消媒体任务
 * @param state 控制上下文
 * @param id 任务标识
 * @returns 任务视图
 */
export const cancelMediaTask = async (
  state: TaskControlState,
  id: string,
  principal?: Principal,
): Promise<MediaTask> => {
  const task = requireTask(state, id, principal);
  if (isTerminalStatus(task.status)) {
    throw new MediaError(409, 'MEDIA_TASK_CONFLICT', '任务已经结束，无法取消');
  }
  task.generation += 1;
  task.status = 'cancelled';
  task.pauseRequested = false;
  task.completedAt = state.now();
  task.updatedAt = task.completedAt;
  task.controller?.abort();
  state.cleanupTemp(task);
  await state.removeOutput(task);
  state.persist();
  state.onFinished?.(snapshotTask(task));
  return snapshotTask(task);
};

/**
 * 重试媒体任务
 * @param state 控制上下文
 * @param id 任务标识
 * @returns 任务视图
 */
export const retryMediaTask = async (
  state: TaskControlState,
  id: string,
  principal?: Principal,
): Promise<MediaTask> => {
  const task = requireTask(state, id, principal);
  if (!canRetryStatus(task.status)) {
    throw new MediaError(
      409,
      'MEDIA_TASK_CONFLICT',
      '仅失败或取消的任务可以重试',
    );
  }
  task.generation += 1;
  task.controller?.abort();
  task.controller = undefined;
  if (task.runner) {
    await task.runner.catch(() => undefined);
    task.runner = undefined;
  }
  state.cleanupTemp(task);
  await state.removeOutput(task);
  state.reserved.delete(task.outputPath);
  const outputPath = resolveOutputPath(task.dir, task.filename, state.reserved);
  state.reserved.add(outputPath);
  task.outputPath = outputPath;
  task.filename = path.basename(outputPath);
  task.status = 'queued';
  task.pauseRequested = false;
  task.progress = 0;
  task.downloadedBytes = 0;
  task.totalBytes = 0;
  task.segmentsCompleted = 0;
  task.error = '';
  delete task.failureReason;
  task.interrupted = false;
  task.completedAt = 0;
  task.updatedAt = state.now();
  state.persist();
  state.startRun(task);
  return snapshotTask(task);
};

/**
 * 清理身份可访问的已结束任务
 * @param state 控制上下文
 * @param principal 当前身份
 * @returns 清理数量
 */
export const clearFinishedMediaTasks = (
  state: TaskControlState,
  principal?: Principal,
): number => {
  let removed = 0;
  for (const [id, task] of state.tasks) {
    if (
      isTerminalStatus(task.status) &&
      canAccessMediaTask(task, principal)
    ) {
      state.tasks.delete(id);
      state.reserved.delete(task.outputPath);
      removed += 1;
    }
  }
  if (removed > 0) {
    state.persist();
  }
  return removed;
};

/**
 * 等待可访问任务结束
 * @param state 控制上下文
 * @param id 任务标识
 * @param principal 当前身份
 * @returns 任务视图
 */
export const waitForMediaCompletion = async (
  state: TaskControlState,
  id: string,
  principal?: Principal,
): Promise<MediaTask | undefined> => {
  const task = state.tasks.get(id);
  if (!task || !canAccessMediaTask(task, principal)) {
    return undefined;
  }
  if (task.runner) {
    await task.runner.catch(() => undefined);
  }
  const current = state.tasks.get(id);
  return current ? snapshotTask(current) : undefined;
};

/**
 * 释放任务运行资源
 * @param state 控制上下文
 */
export const disposeMediaTasks = (state: TaskControlState): void => {
  for (const task of state.tasks.values()) {
    task.controller?.abort();
    state.cleanupTemp(task);
  }
};
