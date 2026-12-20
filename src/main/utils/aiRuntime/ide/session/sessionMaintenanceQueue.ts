// info 会话维护后台队列：按会话键串行、全局并发有界、单个失败隔离、可取消
// info 同一会话的压缩/清理/剥离任务严格按入队顺序执行；不同会话之间受全局并发上限约束

import { Deque } from '@deepseek-ai/dsh-deque';

/** 默认全局并发上限 */
export const DEFAULT_SESSION_MAINTENANCE_CONCURRENCY = 2;

/** 队列任务上下文（signal 在会话取消/关闭/空闲切换时中止） */
export interface SessionMaintenanceTaskContext {
  /** 所属会话键 */
  key: string;
  /** 中止信号 */
  signal: AbortSignal;
}

/** 队列任务 */
export type SessionMaintenanceTask<T> = (
  context: SessionMaintenanceTaskContext,
) => T | Promise<T>;

/** 队列选项 */
export interface SessionMaintenanceQueueOptions {
  /** 全局并发上限（缺省 2，最小 1） */
  concurrency?: number;
}

/** 会话维护队列 */
export interface SessionMaintenanceQueue {
  /** 入队任务并返回该任务自身结果 */
  schedule<T>(
    key: string,
    task: SessionMaintenanceTask<T>,
    signal?: AbortSignal,
  ): Promise<T>;
  /** 取消指定会话的待执行与在途任务，返回取消数量 */
  cancel(key: string): number;
  /** 取消全部待执行与在途任务，返回取消数量 */
  cancelAll(): number;
  /** 等待当前全部任务结算 */
  idle(): Promise<void>;
  /** 销毁队列（之后入队直接失败） */
  dispose(): void;
}

function createAbortError(): Error {
  const error = new Error('session maintenance task aborted');
  error.name = 'AbortError';
  return error;
}

/** 判定错误是否为中止 */
export function isSessionMaintenanceAbort(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

/** 等待并发位（取消时从等待队列移除并拒绝） */
interface SlotWaiter {
  /** 取得并发位 */
  grant: () => void;
  /** 取消等待 */
  abort: () => void;
  /** 是否已取消（保留在队列中由释放路径惰性跳过） */
  cancelled: boolean;
}

/** 把并发上限归一化为正整数 */
function resolveConcurrency(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return DEFAULT_SESSION_MAINTENANCE_CONCURRENCY;
  }
  return Math.max(1, Math.floor(value));
}

/** 创建会话维护后台队列（并发上限缺省取进程默认值） */
export function createSessionMaintenanceQueue(
  options: SessionMaintenanceQueueOptions = {},
): SessionMaintenanceQueue {
  // info 全局并发上限
  const concurrency = resolveConcurrency(options.concurrency);
  // info 正在执行的任务数
  let running = 0;
  // info 等待并发位的任务
  const waiters = new Deque<SlotWaiter>();
  // info 每个会话的串行尾指针（只用于排队，不承接结果）
  const keyTails = new Map<string, Promise<void>>();
  // info 每个会话的在途/待执行任务控制器（取消用）
  const keyControllers = new Map<string, Set<AbortController>>();
  // info 是否已销毁
  let disposed = false;

  /** 从会话控制器集合移除 */
  const unregisterController = (key: string, controller: AbortController): void => {
    const group = keyControllers.get(key);
    if (!group) {
      return;
    }
    group.delete(controller);
    if (group.size === 0) {
      keyControllers.delete(key);
    }
  };

  /** 释放并发位并唤醒下一个等待者 */
  const releaseSlot = (): void => {
    running -= 1;
    while (waiters.size > 0) {
      const next = waiters.popFront();
      if (!next || next.cancelled) {
        continue;
      }
      next.grant();
      return;
    }
  };

  /** 申请并发位（取消时拒绝并移出等待队列） */
  const acquireSlot = (controller: AbortController): Promise<void> => {
    if (controller.signal.aborted) {
      return Promise.reject(createAbortError());
    }
    if (running < concurrency) {
      running += 1;
      return Promise.resolve();
    }
    return new Promise<void>((resolve, reject) => {
      // info 等待者是否已结算
      let settled = false;
      const waiter: SlotWaiter = {
        cancelled: false,
        grant: () => {
          if (settled) {
            return;
          }
          settled = true;
          waiter.cancelled = true;
          controller.signal.removeEventListener('abort', waiter.abort);
          running += 1;
          resolve();
        },
        abort: () => {
          if (settled) {
            return;
          }
          settled = true;
          waiter.cancelled = true;
          reject(createAbortError());
        },
      };
      controller.signal.addEventListener('abort', waiter.abort, { once: true });
      waiters.pushBack(waiter);
    });
  };

  /** 执行单个任务（异常只影响自身结果，不阻塞同键后续任务） */
  const runTask = async <T>(
    key: string,
    controller: AbortController,
    task: SessionMaintenanceTask<T>,
  ): Promise<T> => {
    await acquireSlot(controller);
    try {
      if (controller.signal.aborted) {
        throw createAbortError();
      }
      return await task({ key, signal: controller.signal });
    } finally {
      releaseSlot();
    }
  };

  /** 取消指定会话的全部任务 */
  const cancelByKey = (key: string): number => {
    const group = keyControllers.get(key);
    if (!group) {
      return 0;
    }
    const controllers = [...group];
    for (const controller of controllers) {
      controller.abort();
    }
    keyControllers.delete(key);
    return controllers.length;
  };

  return {
    schedule<T>(
      key: string,
      task: SessionMaintenanceTask<T>,
      signal?: AbortSignal,
    ): Promise<T> {
      if (disposed) {
        return Promise.reject(new Error('session maintenance queue disposed'));
      }
      if (signal?.aborted) {
        return Promise.reject(createAbortError());
      }
      const controller = new AbortController();
      if (signal) {
        signal.addEventListener('abort', () => controller.abort(), { once: true });
      }
      const group = keyControllers.get(key);
      if (group) {
        group.add(controller);
      } else {
        keyControllers.set(key, new Set([controller]));
      }
      const previous = keyTails.get(key) ?? Promise.resolve();
      const result = previous.then(() => runTask(key, controller, task));
      // info 同键尾指针吞掉失败，保证后续任务照常排队
      const settled = result.then(
        () => undefined,
        () => undefined,
      );
      keyTails.set(key, settled);
      void settled.then(() => {
        unregisterController(key, controller);
        if (keyTails.get(key) === settled) {
          keyTails.delete(key);
        }
      });
      return result;
    },
    cancel(key: string): number {
      return cancelByKey(key);
    },
    cancelAll(): number {
      let cancelled = 0;
      for (const key of [...keyControllers.keys()]) {
        cancelled += cancelByKey(key);
      }
      return cancelled;
    },
    async idle(): Promise<void> {
      while (keyTails.size > 0) {
        await Promise.allSettled([...keyTails.values()]);
      }
    },
    dispose(): void {
      if (disposed) {
        return;
      }
      disposed = true;
      for (const key of [...keyControllers.keys()]) {
        const group = keyControllers.get(key);
        if (!group) {
          continue;
        }
        for (const controller of group) {
          controller.abort();
        }
      }
      keyControllers.clear();
      keyTails.clear();
    },
  };
}
