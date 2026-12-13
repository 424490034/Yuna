// info 记忆写入 worker 宿主：串行把整目录读改写放到独立线程，失败安全回退主线程
import { Worker } from 'node:worker_threads';

import type { MemoryNoteInput } from './memdir';
import { applyMemoryWriteOpInline } from './memoryWriteInlineCore';
import type { MemoryWriteOp, MemoryWriteOpResult } from './memoryWriteTypes';
import { memoryWriteWorkerSource } from './memoryWriteWorkerSource';

// info worker 句柄（测试可注入替身）
export interface MemoryWriteWorkerHandle {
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
export interface MemoryWriteWorkerDeps {
  // info 创建 worker
  createWorker?: () => MemoryWriteWorkerHandle;
  // info 单次请求超时
  requestTimeoutMs?: number;
  // info 空闲回收时间
  idleMs?: number;
}

// info 写入 runner（真实宿主或测试替身）
export interface MemoryWriteRunner {
  // info 串行执行一次写入
  run<K extends MemoryWriteOp['kind']>(
    op: Extract<MemoryWriteOp, { kind: K }>,
  ): Promise<MemoryWriteOpResult[K]>;
  // info 销毁 worker 与在途请求
  dispose(): Promise<void>;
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

// info 创建写入 worker 宿主
export function createMemoryWriteWorker(deps: MemoryWriteWorkerDeps = {}): MemoryWriteRunner {
  const requestTimeoutMs = Math.max(100, Math.floor(deps.requestTimeoutMs ?? 10_000));
  const idleMs = Math.max(100, Math.floor(deps.idleMs ?? 60_000));
  // info 当前 worker
  let worker: MemoryWriteWorkerHandle | null = null;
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

  // info worker 异常：重置并拒绝在途请求
  const handleFailure = (error: Error): void => {
    resetWorker();
    failAll(error);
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
    request.reject(new Error(typeof value.error === 'string' ? value.error : 'memory write worker 失败'));
  };

  // info 创建默认 worker
  const createDefaultWorker = (): MemoryWriteWorkerHandle =>
    new Worker(memoryWriteWorkerSource, { eval: true }) as unknown as MemoryWriteWorkerHandle;

  // info 获取或创建 worker
  const ensureWorker = (): MemoryWriteWorkerHandle => {
    if (worker) {
      return worker;
    }
    const created = (deps.createWorker ?? createDefaultWorker)();
    created.on('message', handleMessage);
    created.on('error', (error) => handleFailure(error instanceof Error ? error : new Error(String(error))));
    created.on('exit', (code) => {
      if (worker === created) {
        handleFailure(new Error(`memory write worker 退出（code=${code}）`));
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
  const runNow = <K extends MemoryWriteOp['kind']>(
    op: Extract<MemoryWriteOp, { kind: K }>,
  ): Promise<MemoryWriteOpResult[K]> => {
    const current = ensureWorker();
    const id = String((seq += 1));
    return new Promise<MemoryWriteOpResult[K]>((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        resetWorker();
        reject(new Error('memory write worker 请求超时'));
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
    // info 串行执行一次写入
    run<K extends MemoryWriteOp['kind']>(
      op: Extract<MemoryWriteOp, { kind: K }>,
    ): Promise<MemoryWriteOpResult[K]> {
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
      failAll(new Error('memory write worker disposed'));
    },
  };
}

// info 进程级 worker 宿主
const defaultWorker = createMemoryWriteWorker();

// info 执行一次写入：worker 优先，失败回退主线程实现（失败不阻断）
export async function runMemoryWriteWithFallback<K extends MemoryWriteOp['kind']>(
  runner: MemoryWriteRunner,
  op: Extract<MemoryWriteOp, { kind: K }>,
): Promise<MemoryWriteOpResult[K]> {
  try {
    return await runner.run(op);
  } catch {
    return applyMemoryWriteOpInline(op);
  }
}

// info 追加主题记忆（worker 优先，失败回退主线程）
export async function appendMemoryNotesOffMain(
  root: string,
  notes: MemoryNoteInput[],
): Promise<string[]> {
  return runMemoryWriteWithFallback(defaultWorker, { kind: 'appendNotes', root, notes });
}

// info 重建用户画像（worker 优先，失败回退主线程）
export async function rebuildUserProfileOffMain(root: string): Promise<void> {
  await runMemoryWriteWithFallback(defaultWorker, { kind: 'rebuildProfile', root });
}

// info 重置进程级 worker（仅测试使用）
export async function resetMemoryWriteWorkerForTest(): Promise<void> {
  await defaultWorker.dispose();
}
