/**
 * statsQueryWorkerClient — 消耗统计重活查询的 worker 客户端。
 *
 * 设计：
 * - 优先把构建放到独立 worker 线程，慢查询不阻塞主线程；
 * - worker 入口缺失或线程启动失败时回退同进程构建，保证功能可用；
 * - 缓存/单飞/停止/超时由 statsQueryCore 统一裁决；
 * - 按 scope 停止，避免多个看板互相中止。
 */

import { existsSync } from 'node:fs';
import path from 'node:path';
import { Worker } from 'node:worker_threads';

import { buildCostDashboard } from './costDashboardCore';
import type { CostDashboardInput, CostDashboardResult } from './costDashboardTypes';
import { listDiscoveredPricing } from './discoveredPricingRegistry';
import { StatsQueryCore, type StatsQueryOutcome } from './statsQueryCore';
import {
  STATS_QUERY_WORKER_ENTRY_FILE,
  type StatsQueryWorkerData,
  type StatsQueryWorkerMessage,
} from './statsQueryProtocol';

/** 消耗统计查询选项 */
export interface CostDashboardQueryOptions {
  /** 缓存键 */
  key: string;
  /** 调用方作用域 */
  scope: string;
  /** 强制绕过缓存 */
  refresh?: boolean;
  /** 超时毫秒 */
  timeoutMs?: number;
}

/** worker 执行器（测试可替换） */
export type CostDashboardExecutor = (
  input: CostDashboardInput,
  signal: AbortSignal,
) => Promise<CostDashboardResult>;

/** 全局查询内核（单实例，进程内共享缓存） */
let core: StatsQueryCore<CostDashboardResult> | null = null;

/** 测试注入的执行器 */
let executorOverride: CostDashboardExecutor | null = null;

/** 测试注入的 worker 入口路径（null 恢复默认产物解析） */
let workerEntryOverride: string | null = null;

/** worker 是否已判定不可用（首次失败后回退同进程，避免反复拉起崩溃线程） */
let workerUnavailable = false;

/** 读取或创建查询内核 */
function getCore(): StatsQueryCore<CostDashboardResult> {
  if (!core) {
    core = new StatsQueryCore<CostDashboardResult>();
  }
  return core;
}

/**
 * 解析 worker 入口产物（主进程 bundle 同目录或上一级 chunks 目录）。
 * @returns 入口路径；不存在时返回 null
 */
export function resolveStatsQueryWorkerEntryPath(): string | null {
  // info 测试注入优先：直接使用指定入口，缺失时继续默认产物解析
  if (workerEntryOverride && existsSync(workerEntryOverride)) {
    return workerEntryOverride;
  }
  const direct = path.join(__dirname, STATS_QUERY_WORKER_ENTRY_FILE);
  if (existsSync(direct)) {
    return direct;
  }
  const parent = path.join(__dirname, '..', STATS_QUERY_WORKER_ENTRY_FILE);
  return existsSync(parent) ? parent : null;
}

/** 线程内构建（超时/停止时由外层终止线程） */
function runOnWorker(
  entry: string,
  input: CostDashboardInput,
  signal: AbortSignal,
): Promise<CostDashboardResult> {
  if (signal.aborted) {
    return Promise.reject(new Error('aborted'));
  }
  return new Promise<CostDashboardResult>((resolve, reject) => {
    const data: StatsQueryWorkerData = {
      input,
      discoveredPricing: listDiscoveredPricing(),
    };
    const worker = new Worker(entry, { workerData: data });
    /** 是否已结算 */
    let settled = false;
    /** 清理监听与线程 */
    const cleanup = (terminate: boolean): void => {
      signal.removeEventListener('abort', onAbort);
      if (terminate) {
        void worker.terminate().catch(() => undefined);
      }
    };
    /** 结算成功 */
    const succeed = (result: CostDashboardResult): void => {
      if (settled) return;
      settled = true;
      cleanup(true);
      resolve(result);
    };
    /** 结算失败 */
    const fail = (error: unknown): void => {
      if (settled) return;
      settled = true;
      cleanup(true);
      reject(error instanceof Error ? error : new Error(String(error)));
    };
    /** 外部中止：立即终止线程，不等待构建自然结束 */
    const onAbort = (): void => fail(new Error('aborted'));
    signal.addEventListener('abort', onAbort, { once: true });
    worker.once('message', (message: StatsQueryWorkerMessage) => {
      if (message.ok) {
        succeed(message.result);
        return;
      }
      fail(new Error(message.error));
    });
    worker.once('error', (error) => fail(error));
    worker.once('exit', (code) => {
      if (!settled) {
        fail(new Error(`stats query worker 退出，code=${code}`));
      }
    });
  });
}

/** 同进程构建（worker 不可用时的回退路径） */
function runInline(
  input: CostDashboardInput,
  signal: AbortSignal,
): Promise<CostDashboardResult> {
  if (signal.aborted) {
    return Promise.reject(new Error('aborted'));
  }
  try {
    return Promise.resolve(buildCostDashboard(input));
  } catch (error) {
    return Promise.reject(error);
  }
}

/** 默认执行器：优先 worker；入口缺失或线程失败时回退同进程，保证看板可用 */
const defaultExecutor: CostDashboardExecutor = (input, signal) => {
  if (workerUnavailable) {
    return runInline(input, signal);
  }
  const entry = resolveStatsQueryWorkerEntryPath();
  if (!entry) {
    return runInline(input, signal);
  }
  try {
    return runOnWorker(entry, input, signal).catch((error: unknown) => {
      // info 主动停止/超时不算 worker 不可用；其余失败（含线程模块加载失败）回退同进程
      if (signal.aborted) {
        throw error;
      }
      workerUnavailable = true;
      return runInline(input, signal);
    });
  } catch {
    return runInline(input, signal);
  }
};

/**
 * 查询消耗统计（缓存/单飞/停止/超时由内核统一处理）。
 * @param input 消耗统计输入
 * @param options 查询选项
 * @returns 查询结果
 */
export function queryCostDashboard(
  input: CostDashboardInput,
  options: CostDashboardQueryOptions,
): Promise<StatsQueryOutcome<CostDashboardResult>> {
  const executor = executorOverride ?? defaultExecutor;
  return getCore().query({
    key: options.key,
    scope: options.scope,
    refresh: options.refresh,
    ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
    run: (signal) => executor(input, signal),
  });
}

/**
 * 停止某作用域的消耗统计查询。
 * @param scope 调用方作用域
 */
export function stopCostDashboardQuery(scope: string): void {
  core?.stopScope(scope);
}

/** 清空消耗统计缓存（价目/数据版本变化或显式刷新后使用） */
export function clearCostDashboardQueryCache(): void {
  core?.clearCache();
}

/** 测试注入执行器（返回 null 恢复默认 worker/回退执行） */
export function overrideCostDashboardExecutorForTest(
  executor: CostDashboardExecutor | null,
): void {
  executorOverride = executor;
  workerUnavailable = false;
  core?.dispose();
  core = null;
}

/** 测试注入 worker 入口（null 恢复默认产物解析） */
export function overrideStatsQueryWorkerEntryForTest(entry: string | null): void {
  workerEntryOverride = entry;
  workerUnavailable = false;
}

/** 退出清理：中止全部在途查询并释放缓存 */
export function disposeCostDashboardQueries(): void {
  workerUnavailable = false;
  core?.dispose();
  core = null;
}
