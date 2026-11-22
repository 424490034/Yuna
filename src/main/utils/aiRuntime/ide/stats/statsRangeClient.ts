/**
 * statsRangeClient — 用量范围查询客户端
 *
 * 职责：
 * - 以 statsQueryCore 统一缓存、刷新、单飞、停止与超时语义；
 * - 复用 usageRollup 范围读（干净 rollup ∪ 脏小时原始行）与 side channel 归属；
 * - 范围边界先校验（非有限值 / 起点大于终点）再进入执行；
 * - 缓存键包含数据版本，写入后版本递增即自然失效。
 */

import {
  readUsageStatsRange,
  type UsageStatsRangeRead,
} from '../chat/usageStatsService';
import { StatsQueryCore, type StatsQueryOutcome } from './statsQueryCore';

/** 默认查询作用域 */
export const USAGE_RANGE_DEFAULT_SCOPE = 'usage-range';

/** 范围参数错误码 */
export type UsageRangeErrorCode = 'invalid-range';

/** 范围查询参数错误 */
export class UsageRangeQueryError extends Error {
  /** 稳定错误码 */
  readonly code: UsageRangeErrorCode = 'invalid-range';

  constructor(
    /** 起点 */
    readonly fromMs: number,
    /** 终点 */
    readonly toMs: number,
  ) {
    super(`非法的用量范围：fromMs=${fromMs}, toMs=${toMs}`);
    this.name = 'UsageRangeQueryError';
  }
}

/** 范围查询请求 */
export interface UsageRangeQueryRequest {
  /** 范围起点（含） */
  fromMs: number;
  /** 范围终点（含） */
  toMs: number;
  /** 调用方作用域（停止时按作用域中止） */
  scope?: string;
  /** 强制绕过缓存 */
  refresh?: boolean;
  /** 超时毫秒（缺省沿用内核默认） */
  timeoutMs?: number;
  /** 数据版本（用于缓存失效；缺省 0） */
  version?: number;
}

/** 范围读取体（接收中止信号，便于停止/超时立即结算） */
export type UsageRangeReader = (
  fromMs: number,
  toMs: number,
  signal: AbortSignal,
) => UsageStatsRangeRead | Promise<UsageStatsRangeRead>;

/** 范围查询结果 */
export type UsageRangeQueryOutcome = StatsQueryOutcome<UsageStatsRangeRead>;

/** 全局查询内核（单实例，进程内共享缓存） */
let core: StatsQueryCore<UsageStatsRangeRead> | null = null;

/** 测试注入的读取体 */
let readerOverride: UsageRangeReader | null = null;

/** 读取或创建查询内核 */
function getCore(): StatsQueryCore<UsageStatsRangeRead> {
  if (!core) {
    core = new StatsQueryCore<UsageStatsRangeRead>();
  }
  return core;
}

/** 默认读取体：直接读用量统计范围（rollup + side channel） */
const defaultReader: UsageRangeReader = (fromMs, toMs) => readUsageStatsRange(fromMs, toMs);

/**
 * 校验范围参数。
 *
 * @param request 查询请求
 * @returns 非法时返回错误对象；合法返回 null
 */
function validateRange(request: UsageRangeQueryRequest): UsageRangeQueryError | null {
  const { fromMs, toMs } = request;
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || fromMs > toMs) {
    return new UsageRangeQueryError(fromMs, toMs);
  }
  return null;
}

/**
 * 构造缓存键（范围 + 数据版本）。
 *
 * @param request 查询请求
 * @returns 缓存键
 */
function cacheKeyOf(request: UsageRangeQueryRequest): string {
  return `${request.fromMs}|${request.toMs}|${request.version ?? 0}`;
}

/**
 * 查询范围用量（缓存/单飞/停止/超时由内核统一处理）。
 *
 * @param request 查询请求
 * @param reader 读取体（缺省读用量统计服务；测试可注入）
 * @returns 查询结果
 */
export function queryUsageStatsRange(
  request: UsageRangeQueryRequest,
  reader?: UsageRangeReader,
): Promise<UsageRangeQueryOutcome> {
  const invalid = validateRange(request);
  if (invalid) {
    return Promise.resolve({ status: 'error', result: null, error: invalid });
  }
  const execute = reader ?? readerOverride ?? defaultReader;
  return getCore().query({
    key: cacheKeyOf(request),
    scope: request.scope?.trim() || USAGE_RANGE_DEFAULT_SCOPE,
    refresh: request.refresh === true,
    ...(request.timeoutMs !== undefined ? { timeoutMs: request.timeoutMs } : {}),
    run: async (signal) => {
      if (signal.aborted) {
        throw new Error('aborted');
      }
      return execute(request.fromMs, request.toMs, signal);
    },
  });
}

/**
 * 停止某作用域的在途范围查询。
 *
 * @param scope 调用方作用域
 */
export function stopUsageStatsRange(scope: string): void {
  core?.stopScope(scope);
}

/** 清空范围查询缓存（数据版本变化或显式刷新后使用） */
export function clearUsageStatsRangeCache(): void {
  core?.clearCache();
}

/** 退出清理：中止全部在途查询并释放缓存 */
export function disposeUsageStatsRangeQueries(): void {
  core?.dispose();
  core = null;
}

/**
 * 测试注入读取体（返回 null 恢复默认读取）。
 *
 * @param reader 读取体或 null
 */
export function overrideUsageRangeReaderForTest(reader: UsageRangeReader | null): void {
  readerOverride = reader;
  core?.dispose();
  core = null;
}
