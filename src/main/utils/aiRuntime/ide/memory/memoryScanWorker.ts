// info memdir 扫描 worker 宿主：串行把主题文件扫描放到独立线程，失败安全回退主线程
import { Worker } from 'node:worker_threads';

import { scanMemoryTopicFiles } from './memdir';
import type { MemoryHeader } from './memdir';
import { memoryScanWorkerSource } from './memoryScanWorkerSource';

// info worker 句柄（测试可注入替身）
export interface MemoryScanWorkerHandle {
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
export interface MemoryScanWorkerDeps {
  // info 创建 worker
  createWorker?: () => MemoryScanWorkerHandle;
  // info 单次请求超时
  requestTimeoutMs?: number;
  // info 空闲回收时间
  idleMs?: number;
}

// info 待处理请求
interface PendingRequest {
  resolve: (value: MemoryHeader[]) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

// info 判断未知值是否为普通对象
function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

// info 还原 worker 返回的头信息（丢弃非法项）
function reviveHeaders(value: unknown): MemoryHeader[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const headers: MemoryHeader[] = [];
  for (const item of value) {
    if (!isRecord(item) || typeof item.filename !== 'string' || typeof item.filePath !== 'string') {
      continue;
    }
    headers.push({
      filename: item.filename,
      filePath: item.filePath,
      mtimeMs: typeof item.mtimeMs === 'number' ? item.mtimeMs : 0,
      title: typeof item.title === 'string' ? item.title : null,
      description: typeof item.description === 'string' ? item.description : null,
      type: typeof item.type === 'string' ? item.type : null,
    });
  }
  return headers;
}

// info 创建扫描 worker 宿主
export function createMemoryScanWorker(deps: MemoryScanWorkerDeps = {}) {
  const requestTimeoutMs = Math.max(100, Math.floor(deps.requestTimeoutMs ?? 10_000));
  const idleMs = Math.max(100, Math.floor(deps.idleMs ?? 60_000));
  // info 当前 worker
  let worker: MemoryScanWorkerHandle | null = null;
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
      request.resolve(reviveHeaders(value.result));
      return;
    }
    request.reject(new Error(typeof value.error === 'string' ? value.error : 'memory scan worker 失败'));
  };

  // info 创建默认 worker
  const createDefaultWorker = (): MemoryScanWorkerHandle =>
    new Worker(memoryScanWorkerSource, { eval: true }) as unknown as MemoryScanWorkerHandle;

  // info 获取或创建 worker
  const ensureWorker = (): MemoryScanWorkerHandle => {
    if (worker) {
      return worker;
    }
    const created = (deps.createWorker ?? createDefaultWorker)();
    created.on('message', handleMessage);
    created.on('error', (error) => handleFailure(error instanceof Error ? error : new Error(String(error))));
    created.on('exit', (code) => {
      if (worker === created) {
        handleFailure(new Error(`memory scan worker 退出（code=${code}）`));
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

  // info 立即扫描一次
  const runNow = (memoryDir: string, limit: number): Promise<MemoryHeader[]> => {
    const current = ensureWorker();
    const id = String((seq += 1));
    return new Promise<MemoryHeader[]>((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        resetWorker();
        reject(new Error('memory scan worker 请求超时'));
      }, requestTimeoutMs);
      (timer as { unref?: () => void }).unref?.();
      pending.set(id, { resolve, reject, timer });
      try {
        current.postMessage({ id, memoryDir, limit });
      } catch (error) {
        pending.delete(id);
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  };

  return {
    // info 串行扫描一次
    scan(memoryDir: string, limit: number): Promise<MemoryHeader[]> {
      clearIdle();
      const task = tail.then(
        () => runNow(memoryDir, limit),
        () => runNow(memoryDir, limit),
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
      failAll(new Error('memory scan worker disposed'));
    },
  };
}

// info 进程级 worker 宿主
const defaultWorker = createMemoryScanWorker();

// info 扫描主题文件：worker 优先，失败回退主线程实现
export async function scanMemoryTopicFilesOffMain(
  memoryDir: string,
  limit: number,
): Promise<MemoryHeader[]> {
  try {
    return await defaultWorker.scan(memoryDir, limit);
  } catch {
    return scanMemoryTopicFiles(memoryDir, limit);
  }
}

// info 重置进程级 worker（仅测试使用）
export async function resetMemoryScanWorkerForTest(): Promise<void> {
  await defaultWorker.dispose();
}
