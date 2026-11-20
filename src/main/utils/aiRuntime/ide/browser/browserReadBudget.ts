// info 浏览器快速读共享运行预算：observe / screenshot 等读取共用同一截止时间。
// info 无响应判定与隔离见 browserQuickRead。

import { AsyncLocalStorage } from 'node:async_hooks';

/** 单次浏览器读取的默认运行预算（毫秒） */
export const DEFAULT_BROWSER_READ_BUDGET_MS = 20_000;

/** 预算尾部留白，保证具名失败先于整次超时（毫秒） */
export const BROWSER_READ_BUDGET_SLACK_MS = 1_000;

/** 无响应判定前允许页面正常处理的时间（毫秒） */
export const QUICK_READ_FAIL_FAST_MS = 3_000;

/** 独立探针等待上限（毫秒） */
export const QUICK_READ_PROBE_TIMEOUT_MS = 500;

/** 读取执行域：同一域内的快速读共享截止时间与中止信号 */
export interface BrowserReadScope {
  /** 截止时间戳（毫秒） */
  deadline: number;
  /** 中止信号，预算耗尽时触发 */
  signal: AbortSignal;
  /** 是否已处于快速读内部，嵌套读取不再重置预算 */
  quick: boolean;
}

/** 读取执行域存储（异步上下文隔离，避免不同调用串预算） */
const readScopes = new AsyncLocalStorage<BrowserReadScope>();

/** 无响应页面错误：web 进程停止应答，需要 reload/goto 或关闭标签恢复 */
export class BrowserUnresponsiveError extends Error {
  /** 错误分类，供上层稳定判定 */
  readonly kind = 'unresponsive';

  /** 构造无响应错误 */
  constructor(message: string) {
    super(message);
    this.name = 'BrowserUnresponsiveError';
  }
}

/** 读取预算超时错误：本次读取未在剩余预算内完成 */
export class BrowserReadTimeoutError extends Error {
  /** 错误分类，供上层稳定判定 */
  readonly kind = 'timeout';

  /** 构造超时错误 */
  constructor(message: string) {
    super(message);
    this.name = 'BrowserReadTimeoutError';
  }
}

/** 给定时长时按其值，否则使用默认预算 */
export function resolveBrowserReadBudget(timeoutMs?: number): number {
  if (typeof timeoutMs === 'number' && Number.isFinite(timeoutMs) && timeoutMs > 0) {
    return Math.max(1, Math.floor(timeoutMs));
  }
  return DEFAULT_BROWSER_READ_BUDGET_MS;
}

/** 当前读取执行域的中止信号（无域时为空） */
export function currentBrowserReadSignal(): AbortSignal | undefined {
  return readScopes.getStore()?.signal;
}

/** 是否已处于读取执行域内 */
export function hasBrowserReadScope(): boolean {
  return readScopes.getStore() !== undefined;
}

/** 读取当前执行域（无域时为空） */
export function getBrowserReadScope(): BrowserReadScope | undefined {
  return readScopes.getStore();
}

/** 当前剩余读取预算；无执行域时返回 fallback（毫秒） */
export function remainingBrowserReadMs(
  fallback = DEFAULT_BROWSER_READ_BUDGET_MS,
): number {
  const scope = readScopes.getStore();
  if (!scope) {
    return fallback;
  }
  return Math.max(0, scope.deadline - Date.now());
}

/** 计时器不需要阻止进程退出 */
export function unrefBrowserReadTimer(timer: ReturnType<typeof setTimeout>): void {
  (timer as unknown as { unref?: () => void }).unref?.();
}

/**
 * 在一个共享读取运行域内执行任务；嵌套调用沿用外层截止时间，不再重新起算。
 * @param timeoutMs 单次运行预算（毫秒，缺省用默认值）
 * @param run 实际任务，收到预算中止信号
 */
export async function runWithBrowserReadBudget<T>(
  timeoutMs: number | undefined,
  run: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const existing = readScopes.getStore();
  if (existing) {
    return await run(existing.signal);
  }
  const budget = resolveBrowserReadBudget(timeoutMs);
  const controller = new AbortController();
  const deadline = Date.now() + budget;
  const timer = setTimeout(() => {
    controller.abort(
      new BrowserReadTimeoutError(`browser read budget exhausted after ${budget}ms`),
    );
  }, budget);
  unrefBrowserReadTimer(timer);
  try {
    return await readScopes.run(
      { deadline, signal: controller.signal, quick: false },
      async () => await run(controller.signal),
    );
  } finally {
    clearTimeout(timer);
  }
}

/** 在调用方给定的执行域内运行（快速读内部使用） */
export async function runInBrowserReadScope<T>(
  scope: BrowserReadScope,
  run: () => Promise<T>,
): Promise<T> {
  return await readScopes.run(scope, run);
}

/** 用给定上限等待 promise；超时抛出可识别的读取超时错误 */
export async function withBrowserReadTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  label: string,
): Promise<T> {
  const budget = Math.max(1, Math.floor(timeoutMs));
  return await new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new BrowserReadTimeoutError(`${label} timed out after ${budget}ms`));
    }, budget);
    unrefBrowserReadTimer(timer);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}
