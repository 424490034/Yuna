/**
 * browserMetricsCore — 浏览器控制命令指标（进程内环形窗口，纯内存无 IO）。
 *
 * 口径：
 * - 每次命令派发只记一条样本，按回执结果分类，避免重复计数；
 * - 快速失败（busy/stale/unresponsive）单列，便于核对卡死页面与占用恢复；
 * - 只记录命令类型、结果与耗时，不记录页面内容或 URL。
 */

/** 浏览器命令错误分类（与命令回执一致） */
export type BrowserMetricErrorCode =
  | 'command-timeout'
  | 'unresponsive'
  | 'no-window'
  | 'window-destroyed'
  | 'stale-target'
  | 'busy'
  | 'rejected';

/** 单条命令指标样本 */
export interface BrowserCommandMetricSample {
  /** 命令类型 */
  type: string;
  /** 是否成功 */
  ok: boolean;
  /** 失败分类 */
  errorCode?: BrowserMetricErrorCode;
  /** 耗时（毫秒） */
  durationMs: number;
  /** 是否快速失败 */
  fastFail: boolean;
}

/** 浏览器命令指标快照 */
export interface BrowserCommandMetrics {
  /** 命令总数 */
  total: number;
  /** 成功数 */
  ok: number;
  /** 失败数 */
  failed: number;
  /** 快速失败数 */
  fastFail: number;
  /** 按错误分类计数 */
  byError: Record<string, number>;
  /** 耗时中位数（毫秒） */
  durationP50Ms: number;
  /** 耗时 p95（毫秒） */
  durationP95Ms: number;
}

/** 指标窗口上限（只保留最近样本，避免长会话无限增长） */
export const BROWSER_METRICS_LIMIT = 1000;

/** 快速失败错误分类集合 */
const FAST_FAIL_CODES = new Set<BrowserMetricErrorCode>([
  'busy',
  'stale-target',
  'unresponsive',
]);

/** 采样窗口 */
const samples: BrowserCommandMetricSample[] = [];

/** 计算分位数（空集合返回 0） */
function percentile(values: readonly number[], ratio: number): number {
  if (values.length === 0) {
    return 0;
  }
  /** 升序样本 */
  const sorted = [...values].sort((left, right) => left - right);
  /** 分位下标 */
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * ratio) - 1));
  return sorted[index] ?? 0;
}

/**
 * 记录一条命令指标。
 * @param input 命令类型、结果与耗时
 */
export function recordBrowserCommandMetric(input: {
  type: string;
  ok: boolean;
  errorCode?: BrowserMetricErrorCode;
  durationMs: number;
}): void {
  /** 归一后的耗时 */
  const durationMs = Number.isFinite(input.durationMs) ? Math.max(0, input.durationMs) : 0;
  samples.push({
    type: input.type,
    ok: input.ok,
    ...(input.errorCode ? { errorCode: input.errorCode } : {}),
    durationMs,
    fastFail: !input.ok && input.errorCode !== undefined && FAST_FAIL_CODES.has(input.errorCode),
  });
  if (samples.length > BROWSER_METRICS_LIMIT) {
    samples.splice(0, samples.length - BROWSER_METRICS_LIMIT);
  }
}

/** 读取浏览器命令指标快照 */
export function readBrowserCommandMetrics(): BrowserCommandMetrics {
  /** 成功样本 */
  const okSamples = samples.filter((sample) => sample.ok);
  /** 失败样本 */
  const failedSamples = samples.filter((sample) => !sample.ok);
  /** 错误分类计数 */
  const byError: Record<string, number> = {};
  for (const sample of failedSamples) {
    /** 错误分类键 */
    const key = sample.errorCode ?? 'unknown';
    byError[key] = (byError[key] ?? 0) + 1;
  }
  /** 全部耗时 */
  const durations = samples.map((sample) => sample.durationMs);
  return {
    total: samples.length,
    ok: okSamples.length,
    failed: failedSamples.length,
    fastFail: failedSamples.filter((sample) => sample.fastFail).length,
    byError,
    durationP50Ms: Math.round(percentile(durations, 0.5)),
    durationP95Ms: Math.round(percentile(durations, 0.95)),
  };
}

/** 清空指标窗口（测试用） */
export function resetBrowserCommandMetrics(): void {
  samples.length = 0;
}
