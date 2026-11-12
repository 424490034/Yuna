// info Yuna Browser Relay 宿主核心：并发单飞、失败冷却、结果缓存与释放清理
// info 单次启动判定位于 browserRelayStart，本文件只负责生命周期编排

import {
  computeRelayBackoffMs,
  createBrowserRelayFailureResult,
  isRetryableRelayFailure,
  type BrowserRelayEnsureResult,
} from './browserRelayState';
import type {
  BrowserRelayHost,
  BrowserRelayHostDeps,
  BrowserRelayHostOptions,
  BrowserRelayServerHandle,
} from './browserRelayHostTypes';
import { createBrowserRelayStart } from './browserRelayStart';

/** relay 连接等待窗口（毫秒） */
const CONNECT_WAIT_MS = 15_000;

/** relay 连接轮询间隔（毫秒） */
const POLL_INTERVAL_MS = 150;

/** 启动尝试上限（含首次） */
const MAX_START_ATTEMPTS = 3;

/** 启动失败后的冷却窗口（毫秒；避免每次工具调用都重复重试） */
const FAILURE_COOLDOWN_MS = 5_000;

/** 创建 relay 宿主实例 */
export function createYunaBrowserRelayHost(
  deps: BrowserRelayHostDeps,
  options: BrowserRelayHostOptions = {},
): BrowserRelayHost {
  const maxAttempts = Math.max(1, options.maxAttempts ?? MAX_START_ATTEMPTS);
  const connectWaitMs = options.connectWaitMs ?? CONNECT_WAIT_MS;
  const pollIntervalMs = options.pollIntervalMs ?? POLL_INTERVAL_MS;
  const failureCooldownMs = options.failureCooldownMs ?? FAILURE_COOLDOWN_MS;
  const now = options.now ?? Date.now;

  /** 当前持有的 relay 服务 */
  let server: BrowserRelayServerHandle | null = null;
  /** 并发单飞 Promise */
  let inflight: Promise<BrowserRelayEnsureResult> | null = null;
  /** 最近一次结果 */
  let lastResult: BrowserRelayEnsureResult | null = null;
  /** 最近失败时间 */
  let failedAt = 0;
  /** 是否已释放 */
  let disposed = false;
  /** 代际标记：释放后忽略旧任务 */
  let generation = 0;
  /** 默认等待定时器 */
  const sleepTimers = new Map<ReturnType<typeof setTimeout>, () => void>();

  /** 默认可取消等待 */
  const defaultSleep = (ms: number): Promise<void> =>
    new Promise((resolve) => {
      const timer = setTimeout(() => {
        sleepTimers.delete(timer);
        resolve();
      }, ms);
      timer.unref?.();
      sleepTimers.set(timer, resolve);
    });

  /** 当前等待实现 */
  const sleep = options.sleep ?? defaultSleep;

  /** 停止并清空服务句柄 */
  const stopServer = (): void => {
    const current = server;
    server = null;
    if (!current) {
      return;
    }
    try {
      current.stop();
    } catch {
      // info 停止失败不阻断后续重试
    }
  };

  /** 判断是否已失效 */
  const isStale = (runGeneration: number): boolean =>
    disposed || runGeneration !== generation;

  /** 单次启动判定 */
  const startOnce = createBrowserRelayStart({
    deps,
    connectWaitMs,
    pollIntervalMs,
    now,
    sleep,
    getServer: () => server,
    setServer: (next) => {
      server = next;
    },
    stopServer,
    isDisposed: () => disposed,
  });

  /** 执行有上限的重试流程 */
  const runEnsure = async (runGeneration: number): Promise<BrowserRelayEnsureResult> => {
    let result: BrowserRelayEnsureResult | null = null;
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      if (isStale(runGeneration)) {
        return createBrowserRelayFailureResult('start-error', 'relay-disposed', attempt);
      }
      if (attempt > 0) {
        await sleep(computeRelayBackoffMs(attempt - 1));
        if (isStale(runGeneration)) {
          return createBrowserRelayFailureResult('start-error', 'relay-disposed', attempt);
        }
      }
      const outcome = await startOnce(attempt);
      result = outcome.result;
      lastResult = result;
      if (!outcome.retryable) {
        failedAt = 0;
        return result;
      }
      failedAt = now();
    }
    return result ?? createBrowserRelayFailureResult('start-error', 'relay-start-unavailable', 0);
  };

  /** 确保 relay 可用（并发共享同一个单飞 Promise） */
  const ensure = (): Promise<BrowserRelayEnsureResult> => {
    if (disposed) {
      return Promise.resolve(
        createBrowserRelayFailureResult('start-error', 'relay-disposed', 0),
      );
    }
    if (inflight) {
      return inflight;
    }
    if (
      lastResult &&
      isRetryableRelayFailure(lastResult) &&
      now() - failedAt < failureCooldownMs
    ) {
      return Promise.resolve(lastResult);
    }
    const runGeneration = generation;
    const current = runEnsure(runGeneration).finally(() => {
      if (inflight === current) {
        inflight = null;
      }
    });
    inflight = current;
    return current;
  };

  /** 读取最近一次结果 */
  const getLastResult = (): BrowserRelayEnsureResult | null => lastResult;

  /** 释放定时器、单飞状态与服务 */
  const dispose = (): void => {
    disposed = true;
    generation += 1;
    inflight = null;
    lastResult = null;
    failedAt = 0;
    for (const [timer, resolve] of sleepTimers) {
      clearTimeout(timer);
      resolve();
    }
    sleepTimers.clear();
    stopServer();
  };

  return { ensure, getLastResult, dispose };
}
