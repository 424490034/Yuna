// info 记忆 bank worker 宿主：串行把整库读改写放到独立线程，失败安全回退主线程
import { Worker } from 'node:worker_threads';

import { applyMemoryBankOpInline } from './memoryBankInlineCore';
import type { MemoryBankOp, MemoryBankOpResult } from './memoryBankTypes';
import { memoryBankWorkerSource } from './memoryBankWorkerSource';

// info 对外沿用既有类型导出点
export { applyMemoryBankOpInline } from './memoryBankInlineCore';
export type {
  MemoryBankOp,
  MemoryBankOpResult,
  MemoryBankRecord,
  MemoryBankSearchItem,
} from './memoryBankTypes';

// info worker 句柄（测试可注入替身）
export interface MemoryBankWorkerHandle {
  // info 发送消息
  postMessage(message: unknown): void;
  // info 订阅消息
  on(event: 'message', listener: (value: unknown) => void): void;
  // info 订阅错误
  on(event: 'error', listener: (error: Error) => void): void;
  // info 订阅退出
  on(event: 'exit', listener: (code: number) => void): void;
  // info 终止
  terminate(): Promise<unknown> | void;
  // info 解除事件循环引用
  unref?(): void;
}

// info 宿主依赖
export interface MemoryBankWorkerDeps {
  // info 创建 worker
  createWorker?: () => MemoryBankWorkerHandle;
  // info 单次请求超时
  requestTimeoutMs?: number;
  // info 空闲回收时间
  idleMs?: number;
}

// info 待处理请求
interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

// info 判断未知值是否为普通对象
function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

// info 创建 bank worker 宿主
export function createMemoryBankWorker(deps: MemoryBankWorkerDeps = {}) {
  const requestTimeoutMs = Math.max(100, Math.floor(deps.requestTimeoutMs ?? 10_000));
  const idleMs = Math.max(100, Math.floor(deps.idleMs ?? 60_000));
  // info 当前 worker
  let worker: MemoryBankWorkerHandle | null = null;
  // info 待处理请求表
  const pending = new Map<string, PendingRequest>();
  // info 请求序号
  let seq = 0;
  // info 串行执行尾
  let tail: Promise<unknown> = Promise.resolve();
  // info 空闲回收定时器
  let idleTimer: ReturnType<typeof setTimeout> | null = null;

  // info 清除空闲回收定时器
  const clearIdle = (): void => {
    if (idleTimer !== null) {
      clearTimeout(idleTimer);
      idleTimer = null;
    }
  };

  // info 拒绝全部在途请求
  const failAll = (error: Error): void => {
    for (const request of pending.values()) {
      clearTimeout(request.timer);
      request.reject(error);
    }
    pending.clear();
  };

  // info 重置 worker
  const resetWorker = (): void => {
    clearIdle();
    const current = worker;
    worker = null;
    if (current) {
      try {
        void current.terminate();
      } catch {
        // info worker 已退出
      }
    }
  };

  // info 处理 worker 消息
  const handleMessage = (value: unknown): void => {
    if (!isRecord(value) || typeof value.id !== 'string') {
      return;
    }
    const request = pending.get(value.id);
    if (!request) {
      return;
    }
    pending.delete(value.id);
    clearTimeout(request.timer);
    if (value.ok === true) {
      request.resolve(value.result);
      return;
    }
    request.reject(new Error(typeof value.error === 'string' ? value.error : 'memory bank worker 失败'));
  };

  // info worker 异常：重置并拒绝在途请求
  const handleFailure = (error: Error): void => {
    resetWorker();
    failAll(error);
  };

  // info 创建默认 worker
  const createDefaultWorker = (): MemoryBankWorkerHandle =>
    new Worker(memoryBankWorkerSource, { eval: true }) as unknown as MemoryBankWorkerHandle;

  // info 获取或创建 worker
  const ensureWorker = (): MemoryBankWorkerHandle => {
    if (worker) {
      return worker;
    }
    const created = (deps.createWorker ?? createDefaultWorker)();
    created.on('message', handleMessage);
    created.on('error', (error) => handleFailure(error instanceof Error ? error : new Error(String(error))));
    created.on('exit', (code) => {
      if (worker === created) {
        handleFailure(new Error(`memory bank worker 退出（code=${code}）`));
      }
    });
    created.unref?.();
    worker = created;
    return created;
  };

  // info 调度空闲回收
  const scheduleIdle = (): void => {
    clearIdle();
    if (!worker || pending.size > 0) {
      return;
    }
    idleTimer = setTimeout(() => {
      idleTimer = null;
      if (pending.size === 0) {
        resetWorker();
      }
    }, idleMs);
    (idleTimer as { unref?: () => void }).unref?.();
  };

  // info 立即执行一次请求
  const runNow = <K extends MemoryBankOp['kind']>(
    op: Extract<MemoryBankOp, { kind: K }>,
  ): Promise<MemoryBankOpResult[K]> => {
    const current = ensureWorker();
    const id = String((seq += 1));
    return new Promise<MemoryBankOpResult[K]>((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        resetWorker();
        reject(new Error('memory bank worker 请求超时'));
      }, requestTimeoutMs);
      (timer as { unref?: () => void }).unref?.();
      pending.set(id, { resolve: resolve as (value: unknown) => void, reject, timer });
      try {
        current.postMessage({ id, op });
      } catch (error) {
        pending.delete(id);
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  };

  return {
    // info 串行执行一次操作
    run<K extends MemoryBankOp['kind']>(
      op: Extract<MemoryBankOp, { kind: K }>,
    ): Promise<MemoryBankOpResult[K]> {
      clearIdle();
      const task = tail.then(
        () => runNow(op),
        () => runNow(op),
      );
      tail = task.then(
        () => undefined,
        () => undefined,
      );
      return task.finally(() => scheduleIdle());
    },
    // info 销毁 worker 与在途请求
    async dispose(): Promise<void> {
      resetWorker();
      failAll(new Error('memory bank worker disposed'));
    },
  };
}

// info 进程级 worker 宿主
const defaultWorker = createMemoryBankWorker();

// info 执行一次 bank 操作：worker 优先，失败回退主线程实现
export async function runMemoryBankOp<K extends MemoryBankOp['kind']>(
  op: Extract<MemoryBankOp, { kind: K }>,
): Promise<MemoryBankOpResult[K]> {
  try {
    return await defaultWorker.run(op);
  } catch {
    return applyMemoryBankOpInline(op);
  }
}

// info 重置进程级 worker（仅测试使用）
export async function resetMemoryBankWorkerForTest(): Promise<void> {
  await defaultWorker.dispose();
}
