/**
 * marketplaceCatalogWorker — 市场清单解析 worker 客户端。
 *
 * 说明：
 *   - 独立线程读取清单文件并 JSON.parse，主线程仅收发消息；
 *   - worker 异常、超时或退出即重置，由调用方回落主线程读取；
 *   - 空闲后释放 worker，避免常驻线程。
 */
import { Worker } from 'node:worker_threads';
import { marketplaceCatalogWorkerSource } from './marketplaceCatalogWorkerSource';

/** worker 句柄（便于测试注入） */
export interface MarketplaceCatalogWorkerHandle {
  /** 发送消息 */
  postMessage(message: unknown): void;
  /** 监听消息 */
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

/** 在途消息 */
interface PendingParse {
  /** 成功回调 */
  resolve: (value: unknown) => void;
  /** 失败回调 */
  reject: (error: Error) => void;
  /** 超时定时器 */
  timer: ReturnType<typeof setTimeout>;
}

/** 单次解析超时（毫秒） */
const PARSE_TIMEOUT_MS = 10_000;

/** 空闲回收时长（毫秒） */
const IDLE_MS = 30_000;

/** 判断未知值是否为普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/** 当前 worker */
let worker: MarketplaceCatalogWorkerHandle | null = null;

/** 在途消息表 */
const pending = new Map<string, PendingParse>();

/** 请求序号 */
let seq = 0;

/** 空闲回收定时器 */
let idleTimer: ReturnType<typeof setTimeout> | null = null;

/** 清理空闲定时器 */
function clearIdle(): void {
  if (idleTimer !== null) {
    clearTimeout(idleTimer);
    idleTimer = null;
  }
}

/** 拒绝全部在途消息 */
function failAll(error: Error): void {
  for (const request of pending.values()) {
    clearTimeout(request.timer);
    request.reject(error);
  }
  pending.clear();
}

/** 重置 worker */
function resetWorker(): void {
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
}

/** 处理 worker 消息 */
function handleMessage(value: unknown): void {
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
    request.resolve(value.value);
    return;
  }
  request.reject(new Error(typeof value.error === 'string' ? value.error : 'marketplace catalog worker 失败'));
}

/** 安排空闲回收 */
function scheduleIdle(): void {
  clearIdle();
  if (!worker || pending.size > 0) {
    return;
  }
  idleTimer = setTimeout(() => {
    idleTimer = null;
    if (pending.size === 0) {
      resetWorker();
    }
  }, IDLE_MS);
  (idleTimer as { unref?: () => void }).unref?.();
}

/** 创建默认 worker */
function createDefaultWorker(): MarketplaceCatalogWorkerHandle {
  return new Worker(marketplaceCatalogWorkerSource, { eval: true }) as unknown as MarketplaceCatalogWorkerHandle;
}

/**
 * 启动或复用 worker 并解析清单文件
 *
 * @param manifestPath 清单文件绝对路径
 * @param createWorker 可注入的 worker 创建函数（测试用）
 * @param timeoutMs 单次解析超时
 * @returns 解析后的 JSON 对象
 */
export function spawnWorkerParse(
  manifestPath: string,
  options: { createWorker?: () => MarketplaceCatalogWorkerHandle; timeoutMs?: number } = {},
): Promise<unknown> {
  try {
    if (!worker) {
      const created = (options.createWorker ?? createDefaultWorker)();
      created.on('message', handleMessage);
      created.on('error', (error) => {
        if (worker === created) {
          resetWorker();
          failAll(error instanceof Error ? error : new Error(String(error)));
        }
      });
      created.on('exit', (code) => {
        if (worker === created) {
          resetWorker();
          failAll(new Error(`marketplace catalog worker 退出（code=${code}）`));
        }
      });
      created.unref?.();
      worker = created;
    }
    clearIdle();
    const current = worker;
    const id = String((seq += 1));
    const timeoutMs = Math.max(100, Math.floor(options.timeoutMs ?? PARSE_TIMEOUT_MS));
    return new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        resolveWorkerTimeout();
        reject(new Error('marketplace catalog worker 超时'));
      }, timeoutMs);
      (timer as { unref?: () => void }).unref?.();
      pending.set(id, { resolve, reject, timer });
      try {
        current.postMessage({ id, manifestPath });
      } catch (error) {
        pending.delete(id);
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    }).finally(() => scheduleIdle());
  } catch (error) {
    return Promise.reject(error instanceof Error ? error : new Error(String(error)));
  }
}

/** 解析超时后重置 worker 并拒绝在途请求 */
function resolveWorkerTimeout(): void {
  resetWorker();
  failAll(new Error('marketplace catalog worker 超时'));
}

/** 释放 worker（测试专用） */
export function resetMarketplaceCatalogWorkerForTest(): void {
  resetWorker();
  failAll(new Error('marketplace catalog worker reset'));
}
