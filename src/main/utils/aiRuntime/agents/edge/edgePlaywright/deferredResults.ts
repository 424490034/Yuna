// info deferredResults：挂起执行结果（deferred result）存储（对齐 VS Code DeferredPromise 机制，零旧代码）
// info 定位：超时未完成的页面执行会先登记一条 deferred result，供后续 waitForDeferredResult 续等。
// info 职责：createDeferredResult 生成带 id/promise 的引用、waitForDeferredResult 续等直到 settle、
// info 5 分钟清理定时器自动移除过期条目。

import { randomUUID } from 'node:crypto';

// info 未完成的 deferred result 自动清理周期（5 分钟）
const DEFERRED_RESULT_CLEANUP_MS = 5 * 60_000;

// info 单个 deferred result：id + 底层 promise + 手动 resolve/reject 句柄
export interface EdgeDeferredReference {
  readonly id: string;
  readonly promise: Promise<unknown>;
  // info 由调用方在结果就绪时触发
  resolve(value?: unknown): void;
  // info 由调用方在异常时触发
  reject(reason?: unknown): void;
}

// info deferred result 内部条目
interface InternalEntry {
  readonly reference: EdgeDeferredReference;
  timer: NodeJS.Timeout;
  settled: boolean;
}

// info deferred result 存储：登记/续等/清理
export class EdgeDeferredResultStore {
  private readonly entries = new Map<string, InternalEntry>();

  // info 生成一条新 deferred result（登记 5 分钟清理定时器）
  createDeferredResult(): EdgeDeferredReference {
    const id = randomUUID();
    let resolveFn: ((value?: unknown) => void) | undefined;
    let rejectFn: ((reason?: unknown) => void) | undefined;
    const promise = new Promise<unknown>((resolve, reject) => {
      resolveFn = resolve;
      rejectFn = reject;
    });
    const reference: EdgeDeferredReference = {
      id,
      promise,
      resolve: (value) => resolveFn?.(value),
      reject: (reason) => rejectFn?.(reason),
    };
    const timer = setTimeout(() => {
      this.delete(id);
    }, DEFERRED_RESULT_CLEANUP_MS);
    timer.unref?.();
    this.entries.set(id, { reference, timer, settled: false });
    return reference;
  }

  // info 判断指定 id 是否仍登记在册
  has(id: string): boolean {
    return this.entries.has(id);
  }

  // info 续等某条 deferred result：等待其 settle（含超时）并返回最终结果
  async waitForDeferredResult(id: string, timeoutMs: number): Promise<unknown> {
    const entry = this.entries.get(id);
    if (!entry) {
      throw new Error(`No deferred result found with ID "${id}". It may have been cleaned up or consumed.`);
    }
    // info 消费即从存储移除（保证只续等一次）
    this.delete(id);
    return raceTimeout(entry.reference.promise, timeoutMs);
  }

  // info 移除某条 deferred result（消费/清理共用）
  delete(id: string): void {
    const entry = this.entries.get(id);
    if (!entry) {
      return;
    }
    clearTimeout(entry.timer);
    this.entries.delete(id);
  }

  // info 释放全部（服务销毁/会话结束）
  dispose(): void {
    for (const id of Array.from(this.entries.keys())) {
      this.delete(id);
    }
  }
}

// info 语义化等待：在 timeoutMs 内等待 promise，超时抛错
async function raceTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`Timed out after ${timeoutMs}ms waiting for deferred result`));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}