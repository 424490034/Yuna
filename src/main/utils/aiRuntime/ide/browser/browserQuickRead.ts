// info 浏览器快速读无响应判定：独立探针确认页面卡死后隔离目标并给出 reload/goto 恢复指引。

import {
  BrowserReadTimeoutError,
  BrowserUnresponsiveError,
  QUICK_READ_FAIL_FAST_MS,
  QUICK_READ_PROBE_TIMEOUT_MS,
  getBrowserReadScope,
  remainingBrowserReadMs,
  runInBrowserReadScope,
  unrefBrowserReadTimer,
  withBrowserReadTimeout,
} from './browserReadBudget';

/** 已隔离目标 -> 恢复指引；弱引用避免页面关闭后泄漏 */
const quarantinedTargets = new WeakMap<object, string>();

/** 目标是否已被判定为无响应 */
export function isBrowserTargetQuarantined(target: object): boolean {
  return quarantinedTargets.has(target);
}

/** 读取目标隔离原因（无则为空） */
export function getBrowserTargetQuarantineReason(
  target: object,
): string | undefined {
  return quarantinedTargets.get(target);
}

/** 隔离无响应目标，后续读取快速失败直到导航恢复 */
export function quarantineBrowserTarget(target: object, reason: string): void {
  quarantinedTargets.set(target, reason);
}

/** 清除目标隔离（reload/goto 后调用） */
export function clearBrowserTargetQuarantine(target: object): void {
  quarantinedTargets.delete(target);
}

/** 将父信号的中止传递到子控制器 */
function linkAbort(
  parent: AbortSignal,
  controller: AbortController,
): () => void {
  if (parent.aborted) {
    controller.abort(new BrowserReadTimeoutError('browser read budget exhausted'));
    return () => undefined;
  }
  const onAbort = (): void => {
    controller.abort(new BrowserReadTimeoutError('browser read budget exhausted'));
  };
  parent.addEventListener('abort', onAbort, { once: true });
  return () => parent.removeEventListener('abort', onAbort);
}

/** 读取无响应恢复指引（模型可执行） */
function unresponsiveMessage(label: string, detail: string): string {
  return (
    `unresponsive: ${label} did not answer within ${detail}. ` +
    'The page web process may be stuck. Call reload or navigate (goto) to reload the page, ' +
    'or close the tab and open it again.'
  );
}

/** 预算耗尽时快速失败并给出恢复指引 */
function budgetExhausted(label: string): BrowserUnresponsiveError {
  return new BrowserUnresponsiveError(
    unresponsiveMessage(label, 'the shared read budget'),
  );
}

/** 等待 promise，但中止信号先到时立即失败；迟到结果保持静默 */
async function raceWithAbort<T>(
  promise: Promise<T>,
  signal: AbortSignal,
  errorFactory: () => Error,
): Promise<T> {
  if (signal.aborted) {
    promise.catch(() => undefined);
    throw errorFactory();
  }
  return await new Promise<T>((resolve, reject) => {
    let settled = false;
    const onAbort = (): void => {
      if (settled) {
        return;
      }
      settled = true;
      promise.catch(() => undefined);
      reject(errorFactory());
    };
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        if (settled) {
          return;
        }
        settled = true;
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error) => {
        if (settled) {
          return;
        }
        settled = true;
        signal.removeEventListener('abort', onAbort);
        reject(error);
      },
    );
  });
}

/** 快速读选项 */
export interface BrowserQuickReadOptions<T> {
  /** 读取名称，用于错误归因 */
  label: string;
  /** 目标标识（Page / webContents），用于隔离与恢复 */
  target: object;
  /** 实际读取逻辑，收到共享中止信号 */
  read: (signal: AbortSignal) => Promise<T>;
  /** 独立响应探针；超时即判定无响应，正常返回或报错均视为页面仍应答 */
  probe: () => Promise<unknown>;
  /** 判定前等待时间（毫秒，默认 3000） */
  failFastMs?: number;
  /** 探针等待上限（毫秒，默认 500） */
  probeTimeoutMs?: number;
}

/**
 * 执行一次快速读：与同域读取共享剩余预算；页面卡死时在判定期内快速失败。
 * @param options 快速读选项
 */
export async function runBrowserQuickRead<T>(
  options: BrowserQuickReadOptions<T>,
): Promise<T> {
  const existingReason = getBrowserTargetQuarantineReason(options.target);
  if (existingReason) {
    throw new BrowserUnresponsiveError(existingReason);
  }
  const scope = getBrowserReadScope();
  if (scope?.quick) {
    return await options.read(scope.signal);
  }
  const remaining = remainingBrowserReadMs();
  if (remaining <= 0) {
    throw budgetExhausted(options.label);
  }
  const failFastMs = Math.max(
    1,
    Math.min(options.failFastMs ?? QUICK_READ_FAIL_FAST_MS, remaining),
  );
  const probeTimeoutMs = Math.max(
    1,
    Math.min(options.probeTimeoutMs ?? QUICK_READ_PROBE_TIMEOUT_MS, remaining),
  );
  const controller = new AbortController();
  const parent = scope?.signal;
  const unlink = parent ? linkAbort(parent, controller) : () => undefined;
  const deadline = Date.now() + remaining;
  let unresponsive: BrowserUnresponsiveError | null = null;

  /** 判定无响应并隔离目标，同时中止当前读取 */
  const classify = (detail: string): BrowserUnresponsiveError => {
    if (!unresponsive) {
      unresponsive = new BrowserUnresponsiveError(
        unresponsiveMessage(options.label, detail),
      );
      quarantineBrowserTarget(options.target, unresponsive.message);
      controller.abort(unresponsive);
    }
    return unresponsive;
  };

  // info 到达判定期后运行独立探针；页面仍应答则继续等待，超时才隔离
  const probeTimer = setTimeout(() => {
    void withBrowserReadTimeout(
      Promise.resolve().then(() => options.probe()),
      probeTimeoutMs,
      `${options.label} probe`,
    ).then(
      () => undefined,
      (error) => {
        if (error instanceof BrowserReadTimeoutError && !parent?.aborted) {
          classify(`the page did not answer an independent probe within ${probeTimeoutMs}ms`);
        }
      },
    );
  }, failFastMs);
  unrefBrowserReadTimer(probeTimer);

  try {
    return await runInBrowserReadScope(
      { deadline, signal: controller.signal, quick: true },
      async () =>
        await raceWithAbort(
          options.read(controller.signal),
          controller.signal,
          () => unresponsive ?? budgetExhausted(options.label),
        ),
    );
  } catch (error) {
    if (unresponsive) {
      throw unresponsive;
    }
    if (controller.signal.aborted) {
      throw budgetExhausted(options.label);
    }
    throw error;
  } finally {
    clearTimeout(probeTimer);
    unlink();
    if (!controller.signal.aborted) {
      controller.abort(new BrowserReadTimeoutError('browser read finished'));
    }
  }
}
