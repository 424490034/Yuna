/**
 * webExtractWorkerClient — web 正文提取 worker 客户端
 *
 * 设计：
 * - 大页面（默认 200k 字符以上）才切到独立线程，避免小页面承受线程启动开销；
 * - worker 只做纯本地提取并按选择器切片，主线程只接收有界正文；
 * - 入口产物缺失、线程失败或超时回退同进程提取，保证抓取功能可用；
 * - 外部取消立即终止线程，不等待提取自然结束。
 */
import { existsSync } from 'node:fs';
import path from 'node:path';

import { runWebExtractTask, type WebExtractTaskRequest, type WebExtractTaskResult } from './webExtractTask';
import {
  WEB_EXTRACT_WORKER_ENTRY_FILE,
  WEB_EXTRACT_WORKER_THRESHOLD_CHARS,
  type WebExtractWorkerMessage,
} from './webExtractWorkerProtocol';

// 外部取消错误
export class WebExtractAbortedError extends Error {
  constructor() {
    super('web extract aborted');
    this.name = 'AbortError';
  }
}

// worker 超时错误（超时后回退同进程，不永久禁用线程）
class WebExtractWorkerTimeoutError extends Error {
  constructor() {
    super('web extract worker timeout');
    this.name = 'WebExtractWorkerTimeoutError';
  }
}

// worker 提取选项
export interface WebExtractOffMainOptions {
  // 外部取消信号
  signal?: AbortSignal;
  // worker 超时（毫秒，超时回退同进程）
  timeoutMs?: number;
  // 测试/调用方覆盖 worker 阈值
  thresholdChars?: number;
}

// worker 提取结果
export interface WebExtractOffMainOutcome {
  // 提取结果
  result: WebExtractTaskResult;
  // 是否由 worker 完成提取
  usedWorker: boolean;
}

// 测试注入的 worker 入口路径（null 恢复默认产物解析）
let workerEntryOverride: string | null = null;

// worker 是否已判定不可用（首次失败后回退同进程）
let workerUnavailable = false;

/**
 * 解析 worker 入口产物（主进程 bundle 同目录或上一级）。
 * @returns 入口路径；不存在时返回 null
 */
export function resolveWebExtractWorkerEntryPath(): string | null {
  // info 测试注入优先：直接使用指定入口（存在即用）
  if (workerEntryOverride && existsSync(workerEntryOverride)) {
    return workerEntryOverride;
  }
  const direct = path.join(__dirname, WEB_EXTRACT_WORKER_ENTRY_FILE);
  if (existsSync(direct)) {
    return direct;
  }
  const parent = path.join(__dirname, '..', WEB_EXTRACT_WORKER_ENTRY_FILE);
  return existsSync(parent) ? parent : null;
}

/**
 * 线程内提取（可取消、可超时，结算时终止线程）。
 * @param entry worker 入口路径
 * @param request 提取任务入参
 * @param options 取消与超时选项
 * @returns 提取结果
 */
async function runOnWorker(
  entry: string,
  request: WebExtractTaskRequest,
  options: WebExtractOffMainOptions,
): Promise<WebExtractTaskResult> {
  const { Worker } = await import('node:worker_threads');
  return new Promise<WebExtractTaskResult>((resolve, reject) => {
    const worker = new Worker(entry, { workerData: { request } });
    // 是否已结算
    let settled = false;
    // 超时定时器
    let timer: ReturnType<typeof setTimeout> | undefined;

    // 清理监听并按需终止线程
    const cleanup = (terminate: boolean): void => {
      if (timer) {
        clearTimeout(timer);
        timer = undefined;
      }
      options.signal?.removeEventListener('abort', onAbort);
      if (terminate) {
        void worker.terminate().catch(() => undefined);
      }
    };

    // 结算并终止线程
    const settle = (fn: () => void): void => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup(true);
      fn();
    };

    // 外部取消：立即终止线程
    function onAbort(): void {
      settle(() => reject(new WebExtractAbortedError()));
    }

    if (options.signal) {
      options.signal.addEventListener('abort', onAbort, { once: true });
      if (options.signal.aborted) {
        onAbort();
        return;
      }
    }
    if (typeof options.timeoutMs === 'number' && options.timeoutMs > 0) {
      timer = setTimeout(() => {
        settle(() => reject(new WebExtractWorkerTimeoutError()));
      }, Math.floor(options.timeoutMs));
    }

    worker.once('message', (message: WebExtractWorkerMessage) => {
      if (message.ok) {
        settle(() => resolve(message.result));
        return;
      }
      settle(() => reject(new Error(message.error)));
    });
    worker.once('error', (error) => settle(() => reject(error)));
    worker.once('exit', (code) => {
      if (!settled) {
        settle(() => reject(new Error(`web extract worker 退出，code=${code}`)));
      }
    });
  });
}

/**
 * 提取 HTML 正文：大页面走 worker，其余/失败时同进程提取。
 * @param request 提取任务入参
 * @param options 取消与超时选项
 * @returns 提取结果与是否走线程
 */
export async function extractHtmlOffMain(
  request: WebExtractTaskRequest,
  options: WebExtractOffMainOptions = {},
): Promise<WebExtractOffMainOutcome> {
  const threshold = options.thresholdChars ?? WEB_EXTRACT_WORKER_THRESHOLD_CHARS;

  // 同进程提取回退
  const runInline = async (): Promise<WebExtractOffMainOutcome> => ({
    result: await runWebExtractTask(request),
    usedWorker: false,
  });

  if (options.signal?.aborted) {
    throw new WebExtractAbortedError();
  }
  // info 小页面或线程已判定不可用：直接同进程
  if (request.html.length < threshold || workerUnavailable) {
    return runInline();
  }
  const entry = resolveWebExtractWorkerEntryPath();
  if (!entry) {
    return runInline();
  }
  try {
    const result = await runOnWorker(entry, request, options);
    return { result, usedWorker: true };
  } catch (error) {
    if (error instanceof WebExtractAbortedError || options.signal?.aborted) {
      throw new WebExtractAbortedError();
    }
    // info 超时只回退本次；线程崩溃/模块缺失后永久回退，避免反复拉起崩溃线程
    if (!(error instanceof WebExtractWorkerTimeoutError)) {
      workerUnavailable = true;
    }
    return runInline();
  }
}

/** 测试注入 worker 入口（null 恢复默认产物解析） */
export function overrideWebExtractWorkerEntryForTest(entry: string | null): void {
  workerEntryOverride = entry;
  workerUnavailable = false;
}
