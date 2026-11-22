import type { Aria2RpcClient } from './aria2RpcClient';

/** 等待队列类型 */
type WaiterKind = 'task' | 'global';

/** 等待项 */
interface Waiter {
  /** 等待类型 */
  kind: WaiterKind;
  /** 放行回调 */
  resolve: () => void;
}

/** 任务操作闸门 */
export interface TaskOperationGate {
  /**
   * 串行执行同一任务键上的操作，不同任务键可并行
   * @param key 任务键，通常为 GID
   * @param operation 操作
   * @returns 操作结果
   */
  runTask<T>(key: string, operation: () => Promise<T>): Promise<T>;
  /**
   * 串行执行队列顺序操作
   * 仅与其他队列顺序操作互斥，不阻塞其他任务键
   * @param operation 操作
   * @returns 操作结果
   */
  runQueueOrder<T>(operation: () => Promise<T>): Promise<T>;
  /**
   * 独占执行全局操作，等待所有在途任务操作完成
   * @param operation 操作
   * @returns 操作结果
   */
  runGlobal<T>(operation: () => Promise<T>): Promise<T>;
}

/** 队列顺序操作共享键 */
const QUEUE_ORDER_KEY = 'queue:order';

/** 每个 RPC 客户端共享一套闸门，多个核心实例操作同一引擎时保持顺序 */
const gates = new WeakMap<Aria2RpcClient, TaskOperationGate>();

/**
 * 创建任务操作闸门
 * 锁顺序固定为：全局共享槽 -> 任务键队列 -> 外部资源锁；
 * 禁止反向获取，避免任务操作与全局操作互相等待。
 * @returns 任务操作闸门
 */
export const createTaskOperationGate = (): TaskOperationGate => {
  /** 等待队列 */
  const waiters: Waiter[] = [];
  /** 在途任务操作数 */
  let activeTasks = 0;
  /** 是否有全局操作在途 */
  let globalActive = false;

  /**
   * 按队列顺序放行可执行操作
   */
  const pump = (): void => {
    while (waiters.length > 0) {
      const next = waiters[0];
      if (next.kind === 'global') {
        // 全局操作必须等待所有任务操作释放后再独占执行
        if (globalActive || activeTasks > 0) {
          return;
        }
        waiters.shift();
        globalActive = true;
        next.resolve();
        return;
      }
      // 全局操作在途时不再放行新任务操作
      if (globalActive) {
        return;
      }
      waiters.shift();
      activeTasks += 1;
      next.resolve();
    }
  };

  /**
   * 获取全局共享槽
   * @returns 放行 Promise
   */
  const acquireTaskSlot = (): Promise<void> =>
    new Promise<void>((resolve) => {
      waiters.push({ kind: 'task', resolve });
      pump();
    });

  /**
   * 释放全局共享槽
   */
  const releaseTaskSlot = (): void => {
    activeTasks = Math.max(0, activeTasks - 1);
    pump();
  };

  /**
   * 获取全局独占槽
   * @returns 放行 Promise
   */
  const acquireGlobalSlot = (): Promise<void> =>
    new Promise<void>((resolve) => {
      waiters.push({ kind: 'global', resolve });
      pump();
    });

  /**
   * 释放全局独占槽
   */
  const releaseGlobalSlot = (): void => {
    globalActive = false;
    pump();
  };

  /** 每个任务键的串行尾部 */
  const tails = new Map<string, Promise<void>>();

  /**
   * 在任务键队列中执行操作
   * @param key 任务键
   * @param operation 操作
   * @returns 操作结果
   */
  const runKeyed = <T>(
    key: string,
    operation: () => Promise<T>,
  ): Promise<T> => {
    const previous = tails.get(key) ?? Promise.resolve();
    const run = previous.catch(() => undefined).then(operation);
    const tail = run.then(
      () => undefined,
      () => undefined,
    );
    tails.set(key, tail);
    return run.finally(() => {
      if (tails.get(key) === tail) {
        tails.delete(key);
      }
    });
  };

  /**
   * 在全局共享槽内执行任务键操作
   * @param key 任务键
   * @param operation 操作
   * @returns 操作结果
   */
  const runTask = async <T>(
    key: string,
    operation: () => Promise<T>,
  ): Promise<T> => {
    await acquireTaskSlot();
    try {
      return await runKeyed(key, operation);
    } finally {
      releaseTaskSlot();
    }
  };

  return {
    runTask,
    runQueueOrder: <T>(operation: () => Promise<T>): Promise<T> =>
      runTask(QUEUE_ORDER_KEY, operation),
    runGlobal: async <T>(operation: () => Promise<T>): Promise<T> => {
      await acquireGlobalSlot();
      try {
        return await operation();
      } finally {
        releaseGlobalSlot();
      }
    },
  };
};

/**
 * 获取 RPC 客户端共享的任务操作闸门
 * @param rpc aria2 RPC 客户端
 * @returns 任务操作闸门
 */
export const getTaskOperationGate = (
  rpc: Aria2RpcClient,
): TaskOperationGate => {
  const existing = gates.get(rpc);
  if (existing) {
    return existing;
  }
  const created = createTaskOperationGate();
  gates.set(rpc, created);
  return created;
};
