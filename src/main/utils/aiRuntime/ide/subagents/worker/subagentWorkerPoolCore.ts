/**
 * subagentWorkerPoolCore — 子代理 worker 池（并发、空闲回收、崩溃清理）
 *
 * 语义：
 * - 并发上限由设置决定，超过上限的 acquire 排队等待（不报错、不丢弃）；
 * - worker 空闲超过回收时间自动终止并从池中移除；
 * - worker 退出/崩溃时其租约立即失效（在途请求由 RPC 层 reject），池补位下一个等待者；
 * - shutdown 拒绝全部等待者并终止全部 worker，调用方不会悬挂。
 *
 * 本模块不直接依赖 node:worker_threads，worker 创建由注入工厂提供，便于单测。
 */

import type { SubagentWorkerSettings } from './subagentWorkerSettingsCore';
import { WorkerRpcClosedError } from './workerRpcCore';
import { SubagentWorkerError } from './workerErrorCore';

/** 池内 worker 句柄（生产实现包装 node:worker_threads，测试实现可为内存对象） */
export interface SubagentWorkerHandle {
  /** worker 标识 */
  readonly id: string;
  /** 调用 worker 侧方法 */
  call<T>(method: string, ...args: unknown[]): Promise<T>;
  /** 单向通知 */
  notify(method: string, ...args: unknown[]): void;
  /** 注册本端服务的方法（worker 反向调用主线程） */
  handle(method: string, handler: (...args: unknown[]) => unknown): void;
  /** 注销本端服务的方法 */
  unhandle(method: string): void;
  /** 订阅流事件 */
  onEvent(handler: (name: string, payload: unknown) => void): () => void;
  /** 订阅退出（崩溃/终止）事件 */
  onExit(handler: (reason: string) => void): () => void;
  /** 是否健康（启动超时/退出后不再复用） */
  isHealthy(): boolean;
  /** 终止 worker */
  terminate(reason?: string): Promise<void> | void;
}

/** 池租约（一次子代理任务占用一个 worker） */
export interface SubagentWorkerLease {
  /** 绑定的 worker 标识 */
  readonly workerId: string;
  /** 调用 worker 侧方法（租约失效后返回明确错误） */
  call<T>(method: string, ...args: unknown[]): Promise<T>;
  /** 订阅流事件 */
  onEvent(handler: (name: string, payload: unknown) => void): () => void;
  /** 注册本端服务的方法（宿主桥） */
  handle(method: string, handler: (...args: unknown[]) => unknown): void;
  /** 注销本端服务的方法 */
  unhandle(method: string): void;
  /** 订阅退出事件（worker 崩溃时通知调用方收尾） */
  onExit(handler: (reason: string) => void): () => void;
  /** 终止 worker（卡死/不可恢复失败时调用，终止后租约自动归还） */
  terminate(reason?: string): Promise<void>;
  /** 归还租约（幂等） */
  release(): void;
  /** 是否已归还 */
  readonly released: boolean;
}

/** 池统计 */
export interface SubagentWorkerPoolStats {
  /** 设置是否启用 */
  enabled: boolean;
  /** 当前 worker 数 */
  workers: number;
  /** 忙碌 worker 数 */
  busy: number;
  /** 空闲 worker 数 */
  idle: number;
  /** 等待中的 acquire 数 */
  queued: number;
  /** 累计创建数 */
  created: number;
  /** 累计崩溃数 */
  crashed: number;
  /** 是否已关闭 */
  shutdown: boolean;
}

/** acquire 排队/启动等待超时（缺省 10 秒） */
export const SUBAGENT_WORKER_ACQUIRE_TIMEOUT_MS = 10_000;

/** 池创建选项 */
export interface SubagentWorkerPoolOptions {
  /** worker 设置（enabled=false 时 acquire 直接拒绝） */
  settings: SubagentWorkerSettings;
  /** worker 工厂（异步允许真实启动耗时） */
  createWorker: (id: string) => SubagentWorkerHandle | Promise<SubagentWorkerHandle>;
  /** acquire 等待超时（缺省 10 秒；超时 reject，调用方回退） */
  acquireTimeoutMs?: number;
}

/** 池接口 */
export interface SubagentWorkerPool {
  /** 获取租约（超上限排队） */
  acquire(): Promise<SubagentWorkerLease>;
  /** 统计快照 */
  stats(): SubagentWorkerPoolStats;
  /** 关闭池（拒绝等待者并终止 worker） */
  shutdown(reason?: string): Promise<void>;
}

/** 忙碌 worker 记录 */
interface WorkerRecord {
  /** 句柄 */
  handle: SubagentWorkerHandle;
  /** 是否被租约占用 */
  busy: boolean;
  /** 是否已退出（租约失效判定） */
  dead: boolean;
  /** 池关闭后等待租约归还再终止 */
  draining: boolean;
  /** 空闲回收定时器 */
  idleTimer?: ReturnType<typeof setTimeout>;
  /** 池自身退出订阅解绑 */
  detachPoolExit: () => void;
  /** 当前租约的退出监听 */
  leaseExitHandlers: Set<(reason: string) => void>;
}

/** 等待中的 acquire */
interface WaitingAcquire {
  /** 成功结算 */
  resolve(lease: SubagentWorkerLease): void;
  /** 失败结算 */
  reject(error: Error): void;
  /** 是否已结算（超时后迟到的创建结果直接丢弃） */
  settled: boolean;
  /** 等待超时定时器 */
  timer?: ReturnType<typeof setTimeout>;
}

/** 创建子代理 worker 池 */
export function createSubagentWorkerPool(options: SubagentWorkerPoolOptions): SubagentWorkerPool {
  const { settings } = options;
  const acquireTimeoutMs = options.acquireTimeoutMs ?? SUBAGENT_WORKER_ACQUIRE_TIMEOUT_MS;
  const workers = new Map<string, WorkerRecord>();
  const waiting: WaitingAcquire[] = [];
  let nextWorkerId = 1;
  let creating = 0;
  let created = 0;
  let crashed = 0;
  let shuttingDown = false;
  let shutdownReason = 'pool shutdown';

  /** 清空等待者超时定时器 */
  const clearWaiterTimer = (waiter: WaitingAcquire): void => {
    if (waiter.timer !== undefined) {
      clearTimeout(waiter.timer);
      waiter.timer = undefined;
    }
  };

  /** 成功结算等待者（幂等，先清定时器再 resolve） */
  const resolveWaiter = (waiter: WaitingAcquire, lease: SubagentWorkerLease): void => {
    if (waiter.settled) {
      lease.release();
      return;
    }
    waiter.settled = true;
    clearWaiterTimer(waiter);
    waiter.resolve(lease);
  };

  /** 失败结算等待者（幂等，超时/关闭共用） */
  const rejectWaiter = (waiter: WaitingAcquire, error: Error): void => {
    if (waiter.settled) {
      return;
    }
    waiter.settled = true;
    clearWaiterTimer(waiter);
    const index = waiting.indexOf(waiter);
    if (index >= 0) {
      waiting.splice(index, 1);
    }
    waiter.reject(error);
  };

  /** 为空闲 worker 启动回收定时器 */
  const armIdleTimer = (record: WorkerRecord): void => {
    if (record.idleTimer !== undefined) {
      clearTimeout(record.idleTimer);
    }
    const timer = setTimeout(() => {
      if (record.busy || record.dead || shuttingDown) {
        return;
      }
      forget(record);
      void record.handle.terminate(
        record.handle.isHealthy() ? 'idle-timeout' : 'worker 不健康',
      );
    }, settings.idleTimeoutMs);
    timer.unref?.();
    record.idleTimer = timer;
  };

  /** 清理 worker 记录（退出/回收共用） */
  const forget = (record: WorkerRecord): void => {
    if (record.idleTimer !== undefined) {
      clearTimeout(record.idleTimer);
      record.idleTimer = undefined;
    }
    record.detachPoolExit();
    record.leaseExitHandlers.clear();
    workers.delete(record.handle.id);
  };

  /** 创建租约对象（同一 worker 同时只有一个租约） */
  const createLease = (record: WorkerRecord): SubagentWorkerLease => {
    let released = false;
    const eventDetachers = new Set<() => void>();
    const exitHandler = (reason: string): void => {
      record.dead = true;
      record.leaseExitHandlers.delete(exitHandler);
      void reason;
    };
    record.leaseExitHandlers.add(exitHandler);
    const lease: SubagentWorkerLease = {
      workerId: record.handle.id,
      call<T>(method: string, ...args: unknown[]): Promise<T> {
        if (released || record.dead) {
          return Promise.reject(
            new WorkerRpcClosedError(
              released
                ? `worker ${record.handle.id} 租约已归还`
                : `worker ${record.handle.id} 已退出`,
            ),
          );
        }
        return record.handle.call<T>(method, ...args);
      },
      onEvent(handler) {
        const detach = record.handle.onEvent(handler);
        eventDetachers.add(detach);
        return () => {
          eventDetachers.delete(detach);
          detach();
        };
      },
      handle(method, handler) {
        record.handle.handle(method, handler);
      },
      unhandle(method) {
        record.handle.unhandle(method);
      },
      onExit(handler) {
        record.leaseExitHandlers.add(handler);
        return () => {
          record.leaseExitHandlers.delete(handler);
        };
      },
      async terminate(reason?: string) {
        if (released) {
          return;
        }
        record.dead = true;
        try {
          await record.handle.terminate(reason ?? 'worker 被终止');
        } finally {
          lease.release();
        }
      },
      release() {
        if (released) {
          return;
        }
        released = true;
        record.leaseExitHandlers.delete(exitHandler);
        for (const detach of eventDetachers) {
          detach();
        }
        eventDetachers.clear();
        record.busy = false;
        if (record.draining || shuttingDown || record.dead) {
          forget(record);
          if (!record.dead) {
            void record.handle.terminate(shutdownReason);
          }
          dispatchWaiters();
          return;
        }
        dispatchWaiters();
        if (!record.busy && workers.has(record.handle.id)) {
          armIdleTimer(record);
        }
      },
      get released() {
        return released;
      },
    };
    return lease;
  };

  /** 将空闲 worker 交付给等待者（标记忙碌） */
  const deliver = (record: WorkerRecord, waiter: WaitingAcquire): void => {
    if (waiter.settled) {
      return;
    }
    if (record.idleTimer !== undefined) {
      clearTimeout(record.idleTimer);
      record.idleTimer = undefined;
    }
    record.busy = true;
    resolveWaiter(waiter, createLease(record));
  };

  /** 寻找空闲且健康的 worker（启动超时/退出的 host 永不复用） */
  const findIdle = (): WorkerRecord | undefined => {
    for (const record of workers.values()) {
      if (!record.busy && !record.dead && record.handle.isHealthy()) {
        return record;
      }
    }
    return undefined;
  };

  /** 创建 worker 并交付给等待者 */
  const spawnFor = async (waiter: WaitingAcquire): Promise<void> => {
    creating += 1;
    const id = `subagent-worker-${nextWorkerId++}`;
    try {
      const handle = await options.createWorker(id);
      creating -= 1;
      created += 1;
      if (waiter.settled) {
        void handle.terminate('acquire 已超时');
        return;
      }
      if (shuttingDown) {
        void handle.terminate(shutdownReason);
        rejectWaiter(waiter, new WorkerRpcClosedError(shutdownReason));
        return;
      }
      const record: WorkerRecord = {
        handle,
        busy: false,
        dead: false,
        draining: false,
        detachPoolExit: () => undefined,
        leaseExitHandlers: new Set(),
      };
      workers.set(handle.id, record);
      record.detachPoolExit = handle.onExit((reason) => onWorkerExit(record, reason));
      deliver(record, waiter);
    } catch (error) {
      creating -= 1;
      rejectWaiter(waiter, error instanceof Error ? error : new Error(String(error)));
      dispatchWaiters();
    }
  };

  /** 分发等待者：优先复用空闲 worker，其次在容量内新建，否则继续等待 */
  function dispatchWaiters(): void {
    if (shuttingDown) {
      return;
    }
    while (waiting.length > 0) {
      const waiter = waiting.shift();
      if (!waiter) {
        return;
      }
      const idle = findIdle();
      if (idle) {
        deliver(idle, waiter);
        continue;
      }
      if (workers.size + creating < settings.maxWorkers) {
        void spawnFor(waiter);
        continue;
      }
      waiting.unshift(waiter);
      return;
    }
  }

  /** worker 退出处理：移除记录、统计崩溃、通知租约与补位等待者 */
  const onWorkerExit = (record: WorkerRecord, reason: string): void => {
    if (workers.get(record.handle.id) !== record) {
      return;
    }
    record.dead = true;
    if (!shuttingDown && reason !== 'idle-timeout') {
      crashed += 1;
    }
    const handlers = [...record.leaseExitHandlers];
    forget(record);
    for (const handler of handlers) {
      handler(reason);
    }
    dispatchWaiters();
  };

  return {
    acquire(): Promise<SubagentWorkerLease> {
      if (shuttingDown) {
        return Promise.reject(new WorkerRpcClosedError(shutdownReason));
      }
      if (!settings.enabled) {
        return Promise.reject(
          new WorkerRpcClosedError('子代理 worker 执行未启用（agent.subagentWorker.enabled=false）'),
        );
      }
      return new Promise((resolve, reject) => {
        const waiter: WaitingAcquire = { resolve, reject, settled: false };
        // info 排队/启动都纳入统一等待超时，worker 卡死时调用方可确定回退
        waiter.timer = setTimeout(() => {
          rejectWaiter(
            waiter,
            new SubagentWorkerError(
              'WORKER_ACQUIRE_TIMEOUT',
              `子代理 worker 租约等待超时（${acquireTimeoutMs}ms）`,
            ),
          );
        }, acquireTimeoutMs);
        waiter.timer.unref?.();
        // info 复用空闲 worker
        const idle = findIdle();
        if (idle) {
          deliver(idle, waiter);
          return;
        }
        if (workers.size + creating < settings.maxWorkers) {
          void spawnFor(waiter);
          return;
        }
        waiting.push(waiter);
      });
    },
    stats(): SubagentWorkerPoolStats {
      let busy = 0;
      for (const record of workers.values()) {
        if (record.busy) {
          busy += 1;
        }
      }
      return {
        enabled: settings.enabled,
        workers: workers.size,
        busy,
        idle: workers.size - busy,
        queued: waiting.length,
        created,
        crashed,
        shutdown: shuttingDown,
      };
    },
    async shutdown(reason = 'pool shutdown'): Promise<void> {
      if (shuttingDown) {
        return;
      }
      shuttingDown = true;
      shutdownReason = reason;
      const error = new WorkerRpcClosedError(reason);
      for (const waiter of waiting.splice(0)) {
        rejectWaiter(waiter, error);
      }
      // info 只终止空闲 worker；忙碌 worker 标记 draining，待租约归还时终止，保证在途轮次完成
      const terminations: Promise<void>[] = [];
      for (const record of [...workers.values()]) {
        if (record.busy) {
          record.draining = true;
          continue;
        }
        forget(record);
        terminations.push(Promise.resolve(record.handle.terminate(reason)));
      }
      await Promise.all(terminations);
    },
  };
}
