/**
 * imagePreprocessWorker — 图片预处理下沉 worker 的宿主与安全回退。
 *
 * 口径：
 * - 首次请求懒启动独立 worker，串行执行 sharp 预处理，避免主进程被大图重编码阻塞；
 * - worker 错误、退出或超时即终止并按主进程算法回退，功能不因下沉失败而不可用；
 * - 空闲 60 秒自动回收，不使用 unref 以外的常驻句柄；
 * - 回退仅记录告警，不改变调用方语义。
 */

import { Worker } from 'node:worker_threads';
import { app } from 'electron';
import { aiLogger } from '../../../logger';
import {
  preprocessImageForSend,
  resolvePreprocessTargetBytes,
  type ImagePreprocessResult,
  type PreprocessImageBudgetOptions,
} from './imagePreprocessCore';
import { imagePreprocessWorkerSource } from './imagePreprocessWorkerSource';

/** worker 空闲回收时间（毫秒） */
const WORKER_IDLE_TIMEOUT_MS = 60 * 1000;

/** 单次 worker 预处理超时（毫秒） */
const WORKER_REQUEST_TIMEOUT_MS = 20 * 1000;

/** worker 最小句柄形状（测试可注入替身） */
export interface ImageWorkerHandle {
  /** 发送消息 */
  postMessage(message: unknown): void;
  /** 订阅消息 */
  on(event: 'message', listener: (value: unknown) => void): void;
  /** 订阅错误 */
  on(event: 'error', listener: (error: Error) => void): void;
  /** 订阅退出 */
  on(event: 'exit', listener: (code: number) => void): void;
  /** 终止 */
  terminate(): Promise<unknown> | void;
  /** 解除事件循环引用（存在时调用，避免空闲 worker 阻止进程/测试退出） */
  unref?(): void;
}

/** 宿主依赖（测试可注入） */
export interface ImagePreprocessWorkerDeps {
  /** 创建 worker */
  createWorker?: () => ImageWorkerHandle;
  /** 空闲回收时间（毫秒） */
  idleMs?: number;
  /** 单次请求超时（毫秒） */
  requestTimeoutMs?: number;
}

/** 待处理请求 */
interface PendingRequest {
  /** 成功回调 */
  resolve: (result: ImagePreprocessResult) => void;
  /** 失败回调 */
  reject: (error: Error) => void;
  /** 超时定时器 */
  timer: ReturnType<typeof setTimeout>;
}

/** 判断未知值是否为普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/** 解析应用根目录（worker 内据此解析 sharp） */
function resolveAppPath(): string {
  try {
    return app.getAppPath();
  } catch {
    return process.cwd();
  }
}

/** 还原 worker 返回结果（buffer 反序列化为 Buffer） */
function reviveResult(value: unknown): ImagePreprocessResult {
  if (!isRecord(value) || typeof value.ok !== 'boolean') {
    throw new Error('image worker 返回结果非法');
  }
  if (!value.ok) {
    const kind = typeof value.kind === 'string' ? value.kind : 'decode_failed';
    const detail = typeof value.detail === 'string' ? value.detail : 'unknown';
    if (
      kind !== 'unsupported_format' &&
      kind !== 'decode_failed' &&
      kind !== 'too_large_after_downscale'
    ) {
      throw new Error(`image worker 返回未知失败类型：${kind}`);
    }
    return { ok: false, kind, detail };
  }
  const mimeType = value.mimeType;
  if (
    mimeType !== 'image/png' &&
    mimeType !== 'image/jpeg' &&
    mimeType !== 'image/webp' &&
    mimeType !== 'image/gif'
  ) {
    throw new Error('image worker 返回 MIME 非法');
  }
  if (!(value.buffer instanceof Uint8Array)) {
    throw new Error('image worker 返回字节非法');
  }
  return {
    ok: true,
    mimeType,
    buffer: Buffer.from(value.buffer),
    width: typeof value.width === 'number' ? value.width : 0,
    height: typeof value.height === 'number' ? value.height : 0,
    reencoded: value.reencoded === true,
  };
}

/**
 * 创建图片预处理 worker 宿主。
 * @param deps 宿主依赖
 * @returns 串行执行面与销毁入口
 */
export function createImagePreprocessWorker(deps: ImagePreprocessWorkerDeps = {}) {
  const idleMs = Math.max(100, Math.floor(deps.idleMs ?? WORKER_IDLE_TIMEOUT_MS));
  const requestTimeoutMs = Math.max(
    100,
    Math.floor(deps.requestTimeoutMs ?? WORKER_REQUEST_TIMEOUT_MS),
  );
  /** 当前 worker */
  let worker: ImageWorkerHandle | null = null;
  /** 待处理请求表 */
  const pending = new Map<string, PendingRequest>();
  /** 请求序号 */
  let seq = 0;
  /** 空闲回收定时器 */
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  /** 串行执行尾 */
  let tail: Promise<unknown> = Promise.resolve();

  /** 清除空闲回收定时器 */
  const clearIdle = (): void => {
    if (idleTimer === null) {
      return;
    }
    clearTimeout(idleTimer);
    idleTimer = null;
  };

  /** 拒绝全部待处理请求 */
  const failAll = (error: Error): void => {
    for (const request of pending.values()) {
      clearTimeout(request.timer);
      request.reject(error);
    }
    pending.clear();
  };

  /** 重置 worker（终止并清空引用） */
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

  /** 处理 worker 消息 */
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
      try {
        request.resolve(reviveResult(value.result));
      } catch (error) {
        request.reject(error instanceof Error ? error : new Error(String(error)));
      }
      return;
    }
    request.reject(
      new Error(typeof value.error === 'string' ? value.error : 'image worker 执行失败'),
    );
  };

  /** worker 异常：重置并拒绝在途请求 */
  const handleFailure = (error: Error): void => {
    resetWorker();
    failAll(error);
  };

  /** 创建默认 worker */
  const createDefaultWorker = (): ImageWorkerHandle =>
    new Worker(imagePreprocessWorkerSource, {
      eval: true,
      workerData: { appPath: resolveAppPath() },
    }) as unknown as ImageWorkerHandle;

  /** 获取或创建 worker 并绑定事件 */
  const ensureWorker = (depsCreate?: () => ImageWorkerHandle): ImageWorkerHandle => {
    if (worker) {
      return worker;
    }
    const created = (depsCreate ?? createDefaultWorker)();
    created.on('message', (value) => handleMessage(value));
    created.on('error', (error) => handleFailure(error instanceof Error ? error : new Error(String(error))));
    created.on('exit', (code) => {
      if (worker !== created) {
        return;
      }
      handleFailure(new Error(`image worker 退出（code=${code}）`));
    });
    created.unref?.();
    worker = created;
    return created;
  };

  /** 调度空闲回收 */
  const scheduleIdle = (): void => {
    clearIdle();
    if (!worker || pending.size > 0) {
      return;
    }
    idleTimer = setTimeout(() => {
      idleTimer = null;
      if (pending.size > 0) {
        return;
      }
      resetWorker();
    }, idleMs);
    (idleTimer as { unref?: () => void }).unref?.();
  };

  /** 立即执行一次 worker 预处理 */
  const runNow = (
    raw: Buffer,
    targetBytes: number,
  ): Promise<ImagePreprocessResult> => {
    const current = ensureWorker(deps.createWorker);
    const id = String((seq += 1));
    return new Promise<ImagePreprocessResult>((resolve, reject) => {
      // info 超时视为 worker 卡死：终止并按主进程回退
      const timer = setTimeout(() => {
        pending.delete(id);
        resetWorker();
        reject(new Error('image worker 请求超时'));
      }, requestTimeoutMs);
      (timer as { unref?: () => void }).unref?.();
      pending.set(id, { resolve, reject, timer });
      try {
        current.postMessage({
          type: 'preprocess',
          id,
          targetBytes,
          raw: new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength),
        });
      } catch (error) {
        pending.delete(id);
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  };

  return {
    /**
     * 串行执行一次 worker 预处理。
     * @param raw 原始图片字节
     * @param targetBytes 目标体积
     * @returns 预处理结果
     */
    run(raw: Buffer, targetBytes: number): Promise<ImagePreprocessResult> {
      clearIdle();
      const run = tail.then(
        () => runNow(raw, targetBytes),
        () => runNow(raw, targetBytes),
      );
      tail = run.then(
        () => undefined,
        () => undefined,
      );
      return run.finally(() => scheduleIdle());
    },
    /** 销毁 worker 与全部在途请求 */
    async dispose(): Promise<void> {
      resetWorker();
      failAll(new Error('image worker disposed'));
    },
  };
}

/** 进程级 worker 宿主 */
const defaultWorker = createImagePreprocessWorker();

/** 重置进程级 worker（仅测试使用） */
export async function resetImagePreprocessWorkerForTest(): Promise<void> {
  await defaultWorker.dispose();
}

/** 回退执行依赖（测试可注入） */
export interface ImagePreprocessFallbackDeps {
  /** worker 执行面 */
  run: (raw: Buffer, targetBytes: number) => Promise<ImagePreprocessResult>;
  /** 主进程回退算法 */
  fallback?: (
    raw: Buffer,
    options?: PreprocessImageBudgetOptions,
  ) => Promise<ImagePreprocessResult>;
  /** 回退告警 */
  warn?: (message: string, error: unknown) => void;
}

/**
 * 优先走 worker 预处理；worker 不可用/失败/超时安全回退主进程算法。
 * @param raw 原始图片字节
 * @param options 预算入参
 * @param deps 执行依赖（缺省进程级 worker 与主进程算法）
 * @returns 预处理结果
 */
export async function preprocessImageWithFallback(
  raw: Buffer,
  options: PreprocessImageBudgetOptions | undefined,
  deps: ImagePreprocessFallbackDeps,
): Promise<ImagePreprocessResult> {
  const targetBytes = resolvePreprocessTargetBytes(
    options?.imageTargetBytes,
    options?.providerIdentity,
  );
  try {
    return await deps.run(raw, targetBytes);
  } catch (error) {
    deps.warn?.('[imageWorker] 图片预处理 worker 不可用，回退主进程', error);
    const fallback = deps.fallback ?? preprocessImageForSend;
    return fallback(raw, options);
  }
}

/**
 * 生产入口：worker 优先，失败安全回退主进程。
 * @param raw 原始图片字节
 * @param options 预算入参
 * @returns 预处理结果
 */
export function preprocessImageForSendOffMain(
  raw: Buffer,
  options?: PreprocessImageBudgetOptions,
): Promise<ImagePreprocessResult> {
  return preprocessImageWithFallback(raw, options, {
    run: (buffer, targetBytes) => defaultWorker.run(buffer, targetBytes),
    fallback: preprocessImageForSend,
    warn: (message, error) => aiLogger.warn(message, error),
  });
}
