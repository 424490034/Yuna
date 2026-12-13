/**
 * judgeCacheWorker — find 判官答案缓存的 worker 客户端
 *
 * 说明：
 * - 缓存读取/写入与请求规范化下沉到 worker，主线程只收发消息；
 * - worker 不可用时回落到主线程内联缓存，保证判定流程不中断；
 * - 操作串行执行，空闲后释放 worker，失败即重置并清理在途请求。
 */

import { Worker } from 'node:worker_threads';

import { FindJudgeReplyCache, findJudgeCacheKey } from './judgeCacheWorkerCore';
import { judgeCacheWorkerSource } from './judgeCacheWorkerSource';

/** worker 句柄（便于测试注入） */
export interface JudgeCacheWorkerHandle {
  /** 发送消息 */
  postMessage(message: unknown): void;
  /** 监听消息/错误/退出 */
  on(event: 'message', listener: (value: unknown) => void): void;
  /** 监听错误 */
  on(event: 'error', listener: (error: Error) => void): void;
  /** 监听退出 */
  on(event: 'exit', listener: (code: number) => void): void;
  /** 终止 */
  terminate(): Promise<unknown> | void;
  /** 事件循环解引用 */
  unref?(): void;
}

/** 客户端依赖（测试可注入） */
export interface JudgeCacheWorkerDeps {
  /** 创建 worker */
  createWorker?: () => JudgeCacheWorkerHandle;
  /** 单次请求超时 */
  requestTimeoutMs?: number;
  /** 空闲回收时间 */
  idleMs?: number;
  /** 内联回落缓存条目存活时长 */
  ttlMs?: number;
  /** 内联回落缓存容量上限 */
  maxEntries?: number;
  /** 内联回落缓存时钟源 */
  now?: () => number;
}

/** 缓存运行器（get/set 均为异步） */
export interface JudgeReplyCacheRunner {
  /** 读取缓存：命中返回模型回复文本 */
  get(modelId: string, request: unknown): Promise<string | undefined>;
  /** 写入缓存 */
  set(modelId: string, request: unknown, value: string): Promise<void>;
  /** 释放 worker */
  dispose(): Promise<void>;
}

/** 缓存操作 */
interface CacheOp {
  /** 操作类别 */
  kind: 'get' | 'set';
  /** 模型标识 */
  modelId: string;
  /** 判定请求 */
  request: unknown;
  /** 写入值（set） */
  value?: string;
}

/** 在途请求 */
interface PendingRequest {
  /** 成功回调 */
  resolve: (value: unknown) => void;
  /** 失败回调 */
  reject: (error: Error) => void;
  /** 超时定时器 */
  timer: ReturnType<typeof setTimeout>;
}

/** 判断未知值是否为普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/** 创建 find 判官缓存 worker 客户端 */
export function createJudgeCacheWorker(deps: JudgeCacheWorkerDeps = {}): JudgeReplyCacheRunner {
  const requestTimeoutMs = Math.max(100, Math.floor(deps.requestTimeoutMs ?? 10_000));
  const idleMs = Math.max(100, Math.floor(deps.idleMs ?? 60_000));
  // 内联回落缓存（worker 失败时保底）
  const inline = new FindJudgeReplyCache(deps.ttlMs, deps.maxEntries, deps.now);
  // 当前 worker
  let worker: JudgeCacheWorkerHandle | null = null;
  // 在途请求
  const pending = new Map<string, PendingRequest>();
  // 请求序号
  let seq = 0;
  // 串行执行尾
  let tail: Promise<unknown> = Promise.resolve();
  // 空闲回收定时器
  let idleTimer: ReturnType<typeof setTimeout> | null = null;

  // 清理空闲定时器
  const clearIdle = (): void => {
    if (idleTimer !== null) {
      clearTimeout(idleTimer);
      idleTimer = null;
    }
  };

  // 拒绝全部在途请求
  const failAll = (error: Error): void => {
    for (const request of pending.values()) {
      clearTimeout(request.timer);
      request.reject(error);
    }
    pending.clear();
  };

  // 重置 worker
  const resetWorker = (): void => {
    clearIdle();
    const current = worker;
    worker = null;
    if (current) {
      try {
        void current.terminate();
      } catch {
        // worker 已退出
      }
    }
  };

  // worker 异常：重置并拒绝在途请求
  const handleFailure = (error: Error): void => {
    resetWorker();
    failAll(error);
  };

  // 处理 worker 消息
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
    request.reject(new Error(typeof value.error === 'string' ? value.error : 'judge cache worker 失败'));
  };

  // 创建默认 worker
  const createDefaultWorker = (): JudgeCacheWorkerHandle =>
    new Worker(judgeCacheWorkerSource, { eval: true }) as unknown as JudgeCacheWorkerHandle;

  // 获取或创建 worker
  const ensureWorker = (): JudgeCacheWorkerHandle => {
    if (worker) {
      return worker;
    }
    const created = (deps.createWorker ?? createDefaultWorker)();
    created.on('message', handleMessage);
    created.on('error', (error) => handleFailure(error instanceof Error ? error : new Error(String(error))));
    created.on('exit', (code) => {
      if (worker === created) {
        handleFailure(new Error(`judge cache worker 退出（code=${code}）`));
      }
    });
    created.unref?.();
    worker = created;
    return created;
  };

  // 安排空闲回收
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

  // 立即执行一次缓存操作
  const runNow = (op: CacheOp): Promise<unknown> => {
    const current = ensureWorker();
    const id = String((seq += 1));
    return new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        resetWorker();
        reject(new Error('judge cache worker 超时'));
      }, requestTimeoutMs);
      (timer as { unref?: () => void }).unref?.();
      pending.set(id, { resolve, reject, timer });
      try {
        current.postMessage({ id, op });
      } catch (error) {
        pending.delete(id);
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  };

  // 串行执行一次缓存操作
  const run = (op: CacheOp): Promise<unknown> => {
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
  };

  return {
    // 读取缓存，worker 失败回落内联
    async get(modelId: string, request: unknown): Promise<string | undefined> {
      try {
        const result = await run({ kind: 'get', modelId, request });
        return typeof result === 'string' ? result : undefined;
      } catch {
        return inline.get(findJudgeCacheKey(modelId, request));
      }
    },
    // 写入缓存，worker 失败回落内联
    async set(modelId: string, request: unknown, value: string): Promise<void> {
      try {
        await run({ kind: 'set', modelId, request, value });
      } catch {
        inline.set(findJudgeCacheKey(modelId, request), value);
      }
    },
    // 释放 worker
    async dispose(): Promise<void> {
      resetWorker();
      failAll(new Error('judge cache worker disposed'));
    },
  };
}

/** 进程级 find 判官缓存客户端 */
const defaultRunner = createJudgeCacheWorker();

/** 读取 find 判官缓存（worker 优先，失败回落内联） */
export async function getCachedFindJudgeReply(
  modelId: string,
  request: unknown,
): Promise<string | undefined> {
  return defaultRunner.get(modelId, request);
}

/** 写入 find 判官缓存（worker 优先，失败回落内联） */
export async function setCachedFindJudgeReply(
  modelId: string,
  request: unknown,
  value: string,
): Promise<void> {
  await defaultRunner.set(modelId, request, value);
}
