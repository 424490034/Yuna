/**
 * proToolRunnerCore — 专业工具外部运行器核心
 *
 * 负责并发槽位、排队、取消与结果转发；
 * 单进程的真实执行由 proToolProcessCore 完成。
 */

import { executeProTool } from './proToolProcessCore';
import {
  PRO_TOOL_DEFAULT_MAX_CONCURRENT,
  buildCancelledResult,
  normalizePositive,
  type ProToolRunOptions,
  type ProToolRunResult,
  type ProToolRunnerOptions,
  type ProToolWaiter,
} from './proToolRunnerTypes';

/** 导出运行器默认值、参数与结果类型 */
export {
  PRO_TOOL_DEFAULT_TIMEOUT_MS,
  PRO_TOOL_DEFAULT_MAX_OUTPUT_BYTES,
  PRO_TOOL_DEFAULT_MAX_CONCURRENT,
  type ProToolRunnerOptions,
  type ProToolRunOptions,
  type ProToolRunResult,
} from './proToolRunnerTypes';

/** 专业工具运行器（真实子进程、无 shell、并发受限） */
export class ProToolRunner {
  /** 最大并发数 */
  private readonly maxConcurrent: number;
  /** 当前活动进程数 */
  private active = 0;
  /** 等待槽位的队列 */
  private readonly waiters: ProToolWaiter[] = [];

  /** 创建运行器 */
  constructor(options?: ProToolRunnerOptions) {
    this.maxConcurrent = Math.max(1, normalizePositive(options?.maxConcurrent, PRO_TOOL_DEFAULT_MAX_CONCURRENT));
  }

  /** 当前活动进程数 */
  get activeCount(): number {
    return this.active;
  }

  /** 当前排队数 */
  get pendingCount(): number {
    return this.waiters.length;
  }

  /** 执行一次外部工具 */
  async run(options: ProToolRunOptions): Promise<ProToolRunResult> {
    if (options.signal?.aborted) {
      return buildCancelledResult();
    }
    const acquired = await this.acquire(options.signal);
    if (!acquired) {
      return buildCancelledResult();
    }
    try {
      return await executeProTool(options);
    } finally {
      this.release();
    }
  }

  /** 申请并发槽位（排队期间支持取消） */
  private acquire(signal?: AbortSignal): Promise<boolean> {
    if (signal?.aborted) {
      return Promise.resolve(false);
    }
    if (this.active < this.maxConcurrent) {
      this.active += 1;
      return Promise.resolve(true);
    }
    return new Promise<boolean>((resolve) => {
      let settled = false;
      // 取消监听占位，供结算时移除
      let onAbort = (): void => undefined;
      // 完成排队并移除取消监听
      const settle = (acquired: boolean): void => {
        if (settled) {
          return;
        }
        settled = true;
        signal?.removeEventListener('abort', onAbort);
        resolve(acquired);
      };
      const waiter: ProToolWaiter = { resolve: settle };
      // 排队期间取消：移出队列并返回未获得槽位
      onAbort = (): void => {
        const index = this.waiters.indexOf(waiter);
        if (index >= 0) {
          this.waiters.splice(index, 1);
        }
        settle(false);
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      this.waiters.push(waiter);
    });
  }

  /** 释放并发槽位或移交给下一个等待者 */
  private release(): void {
    const waiter = this.waiters.shift();
    if (waiter) {
      waiter.resolve(true);
      return;
    }
    this.active -= 1;
  }
}

/** 创建专业工具运行器 */
export function createProToolRunner(options?: ProToolRunnerOptions): ProToolRunner {
  return new ProToolRunner(options);
}
