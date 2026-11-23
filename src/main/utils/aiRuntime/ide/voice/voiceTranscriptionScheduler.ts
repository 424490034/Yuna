/**
 * 语音转写调度器（最终优先 + 有界队列 + 可取消）
 *
 * 口径：
 * - 最终转写优先于预览：队列按优先级出队，第一个后空出的执行位先给最终转写；
 * - 预览队列有上限，慢设备堆积时直接拒绝新预览，避免拖慢录音主链与最终转写；
 * - 同一会话键的新预览会取消尚未开始的旧预览，减少过期预览占用执行位；
 * - 取消只作用于排队中任务；已在推理的任务无法中断，由调用方丢弃过期结果。
 */

/** 转写优先级 */
export type VoiceTranscriptionPriority = 'final' | 'preview';

/** 调度任务选项 */
export interface VoiceTranscriptionTaskOptions {
  /** 优先级 */
  priority: VoiceTranscriptionPriority;
  /** 去重/取消键（预览按会话 id） */
  key?: string;
  /** 取消信号（排队期间可中止） */
  signal?: AbortSignal;
}

/** 调度器容量配置 */
export interface VoiceTranscriptionSchedulerOptions {
  /** 并发执行位，缺省 1（与本地推理串行口径一致） */
  maxConcurrent?: number;
  /** 预览排队上限，缺省 2 */
  maxQueuedPreviews?: number;
  /** 最终转写排队上限，缺省 32 */
  maxQueuedFinals?: number;
}

/** 调度错误码 */
export type VoiceTranscriptionQueueErrorCode =
  | 'queue-full'
  | 'cancelled'
  | 'aborted';

/** 调度错误（队列满/被取消/已中止） */
export class VoiceTranscriptionQueueError extends Error {
  /** 错误码 */
  readonly code: VoiceTranscriptionQueueErrorCode;

  constructor(code: VoiceTranscriptionQueueErrorCode, message: string) {
    super(message);
    this.name = 'VoiceTranscriptionQueueError';
    this.code = code;
  }
}

/** 排队条目 */
interface QueueEntry {
  /** 优先级 */
  priority: VoiceTranscriptionPriority;
  /** 去重键 */
  key?: string;
  /** 取消信号 */
  signal?: AbortSignal;
  /** 任务体 */
  task: () => Promise<unknown>;
  /** 成功回调 */
  resolve: (value: unknown) => void;
  /** 失败回调 */
  reject: (error: Error) => void;
  /** 中止监听器 */
  onAbort?: () => void;
}

/**
 * 创建语音转写调度器。
 * @param options 容量配置
 * @returns 调度操作面
 */
export function createVoiceTranscriptionScheduler(
  options: VoiceTranscriptionSchedulerOptions = {},
) {
  const maxConcurrent = Math.max(1, Math.floor(options.maxConcurrent ?? 1));
  const maxQueuedPreviews = Math.max(0, Math.floor(options.maxQueuedPreviews ?? 2));
  const maxQueuedFinals = Math.max(1, Math.floor(options.maxQueuedFinals ?? 32));
  /** 最终转写队列 */
  const finalQueue: QueueEntry[] = [];
  /** 预览队列 */
  const previewQueue: QueueEntry[] = [];
  /** 运行中任务数 */
  let active = 0;

  /** 从队列移除条目并拒绝 */
  const rejectEntry = (
    entry: QueueEntry,
    code: VoiceTranscriptionQueueErrorCode,
    message: string,
  ): void => {
    if (entry.onAbort && entry.signal) {
      entry.signal.removeEventListener('abort', entry.onAbort);
    }
    entry.reject(new VoiceTranscriptionQueueError(code, message));
  };

  /** 按队列移除条目 */
  const removeFrom = (queue: QueueEntry[], entry: QueueEntry): boolean => {
    const index = queue.indexOf(entry);
    if (index < 0) {
      return false;
    }
    queue.splice(index, 1);
    return true;
  };

  /** 取消指定键的排队任务（预览换新时收敛） */
  const cancelQueuedByKey = (key: string): number => {
    let cancelled = 0;
    for (const queue of [finalQueue, previewQueue]) {
      for (const entry of [...queue]) {
        if (entry.key !== key) {
          continue;
        }
        if (removeFrom(queue, entry)) {
          rejectEntry(entry, 'cancelled', `转写任务已取消：${key}`);
          cancelled += 1;
        }
      }
    }
    return cancelled;
  };

  /** 启动下一个可执行任务 */
  const pump = (): void => {
    while (active < maxConcurrent) {
      const entry = finalQueue.shift() ?? previewQueue.shift();
      if (!entry) {
        return;
      }
      if (entry.onAbort && entry.signal) {
        entry.signal.removeEventListener('abort', entry.onAbort);
      }
      active += 1;
      Promise.resolve()
        .then(() => entry.task())
        .then(
          (value) => entry.resolve(value),
          (error) => entry.reject(error instanceof Error ? error : new Error(String(error))),
        )
        .finally(() => {
          active -= 1;
          pump();
        });
    }
  };

  return {
    /**
     * 入队并执行一个转写任务。
     * @param taskOptions 优先级/键/取消信号
     * @param task 任务体
     * @returns 任务结果
     */
    run<T>(
      taskOptions: VoiceTranscriptionTaskOptions,
      task: () => Promise<T>,
    ): Promise<T> {
      if (taskOptions.signal?.aborted) {
        return Promise.reject(
          new VoiceTranscriptionQueueError('aborted', '转写任务已中止'),
        );
      }
      if (taskOptions.priority === 'preview') {
        if (previewQueue.length >= maxQueuedPreviews) {
          return Promise.reject(
            new VoiceTranscriptionQueueError('queue-full', '预览转写队列已满'),
          );
        }
        if (taskOptions.key) {
          cancelQueuedByKey(taskOptions.key);
        }
      } else if (finalQueue.length >= maxQueuedFinals) {
        return Promise.reject(
          new VoiceTranscriptionQueueError('queue-full', '最终转写队列已满'),
        );
      }

      return new Promise<T>((resolve, reject) => {
        const entry: QueueEntry = {
          priority: taskOptions.priority,
          ...(taskOptions.key ? { key: taskOptions.key } : {}),
          ...(taskOptions.signal ? { signal: taskOptions.signal } : {}),
          task: task as () => Promise<unknown>,
          resolve: resolve as (value: unknown) => void,
          reject,
        };
        if (taskOptions.signal) {
          entry.onAbort = () => {
            const removed =
              removeFrom(finalQueue, entry) || removeFrom(previewQueue, entry);
            if (removed) {
              rejectEntry(entry, 'aborted', '转写任务已中止');
            }
          };
          taskOptions.signal.addEventListener('abort', entry.onAbort, { once: true });
        }
        if (taskOptions.priority === 'final') {
          finalQueue.push(entry);
        } else {
          previewQueue.push(entry);
        }
        pump();
      });
    },
    /** 取消指定键的排队任务 */
    cancelQueuedByKey,
    /** 当前队列深度（诊断/测试） */
    pending(): { final: number; preview: number; active: number } {
      return { final: finalQueue.length, preview: previewQueue.length, active };
    },
    /** 清空排队任务（仅测试使用；运行中任务不受影响） */
    resetQueuedForTest(): void {
      for (const queue of [finalQueue, previewQueue]) {
        for (const entry of queue) {
          rejectEntry(entry, 'cancelled', '调度器已重置');
        }
        queue.length = 0;
      }
    },
  };
}

/** 语音转写调度器操作面类型 */
export type VoiceTranscriptionScheduler = ReturnType<
  typeof createVoiceTranscriptionScheduler
>;

/** 进程级调度器（预览与最终转写共用，保证最终优先） */
export const voiceTranscriptionScheduler: VoiceTranscriptionScheduler =
  createVoiceTranscriptionScheduler();
