// info 浏览器操作指标：打开 / 截图 / observe / fail-fast 的进程内计数与延迟聚合
// info 同时把每次操作写入 observability span，属性只含固定分类、计数与耗时
// info 隐私约束：不采集 URL、标题、页面正文、回执正文或任何标签内容

import { SpanStatusCode, trace, type Span, type Tracer } from '@opentelemetry/api';

import { TRACER_NAME } from '../../observability/constants';
import { isTracePreferenceEnabled } from '../../observability/runtime/tracePreference';
import type { BrowserCommandErrorCode } from './browserCommandPending';

/** 指标操作类别：打开、截图、observe 与其它控制命令 */
export type BrowserMetricOperation = 'open' | 'screenshot' | 'observe' | 'command';

/** fail-fast 原因沿用浏览器命令错误分类，保证回读口径稳定 */
export type BrowserMetricFailFastReason = BrowserCommandErrorCode;

/** 操作类别全集（快照按固定顺序输出） */
const OPERATIONS: readonly BrowserMetricOperation[] = [
  'open',
  'screenshot',
  'observe',
  'command',
];

/** fail-fast 原因全集（快照按固定顺序输出） */
const FAIL_FAST_REASONS: readonly BrowserMetricFailFastReason[] = [
  'command-timeout',
  'unresponsive',
  'no-window',
  'window-destroyed',
  'stale-target',
  'busy',
  'rejected',
];

/** 单个操作类别的累计统计 */
export interface BrowserOperationMetrics {
  /** 调用次数 */
  count: number;
  /** 成功次数 */
  ok: number;
  /** 快速失败次数 */
  failFast: number;
  /** 累计耗时（毫秒） */
  totalMs: number;
  /** 单次最大耗时（毫秒） */
  maxMs: number;
  /** 最近一次耗时（毫秒） */
  lastMs: number;
}

/** 浏览器指标快照（可序列化回读） */
export interface BrowserMetricsSnapshot {
  /** 统计起点时间戳（毫秒） */
  since: number;
  /** 最近更新时间戳（毫秒） */
  updatedAt: number;
  /** 各操作类别统计 */
  operations: Record<BrowserMetricOperation, BrowserOperationMetrics>;
  /** 快速失败统计 */
  failFast: {
    /** 快速失败总数 */
    total: number;
    /** 按原因分类的计数 */
    byReason: Record<BrowserMetricFailFastReason, number>;
  };
}

/** 记录一次操作的入参；不接收任何页面内容字段 */
export interface RecordBrowserOperationInput {
  /** 操作类别 */
  operation: BrowserMetricOperation;
  /** 是否成功 */
  ok: boolean;
  /** 本次耗时（毫秒） */
  durationMs: number;
  /** 失败原因（仅失败时提供，固定分类） */
  reason?: BrowserMetricFailFastReason;
  /** 测试可注入 tracer；生产缺省按 trace 偏好取全局 tracer */
  tracer?: Tracer;
}

/** 新建单类别统计 */
function createOperationMetrics(): BrowserOperationMetrics {
  return { count: 0, ok: 0, failFast: 0, totalMs: 0, maxMs: 0, lastMs: 0 };
}

/** 新建全类别统计表 */
function createOperationTable(): Record<BrowserMetricOperation, BrowserOperationMetrics> {
  return {
    open: createOperationMetrics(),
    screenshot: createOperationMetrics(),
    observe: createOperationMetrics(),
    command: createOperationMetrics(),
  };
}

/** 新建 fail-fast 分类计数 */
function createFailFastCounters(): Record<BrowserMetricFailFastReason, number> {
  return {
    'command-timeout': 0,
    unresponsive: 0,
    'no-window': 0,
    'window-destroyed': 0,
    'stale-target': 0,
    busy: 0,
    rejected: 0,
  };
}

/** 各操作类别统计（进程内累计，进程退出即清空） */
const operationTable = createOperationTable();

/** fail-fast 分类计数 */
const failFastCounters = createFailFastCounters();

/** fail-fast 总数 */
let failFastTotal = 0;

/** 统计起点时间戳 */
let metricsSince = Date.now();

/** 最近更新时间戳 */
let metricsUpdatedAt = metricsSince;

/** 写入一条操作 span；属性只含固定分类、结果与耗时 */
function emitOperationSpan(input: RecordBrowserOperationInput, durationMs: number): void {
  // info 生产路径按 trace 偏好决定是否创建 span，关闭时不产生任何开销
  const tracer = input.tracer ?? (isTracePreferenceEnabled() ? trace.getTracer(TRACER_NAME) : undefined);
  if (!tracer) {
    return;
  }
  const span: Span = tracer.startSpan('browser.operation');
  try {
    span.setAttribute('browser.operation', input.operation);
    span.setAttribute('browser.outcome', input.ok ? 'ok' : 'fail-fast');
    span.setAttribute('browser.duration_ms', durationMs);
    span.setAttribute('tags', 'Browser');
    if (!input.ok && input.reason) {
      span.setAttribute('browser.fail_fast_reason', input.reason);
      span.setStatus({ code: SpanStatusCode.ERROR, message: input.reason });
    }
  } finally {
    span.end();
  }
}

/**
 * 记录一次浏览器操作：累计计数与延迟，并写入 observability span。
 * @param input 操作类别、结果、耗时与固定失败分类
 */
export function recordBrowserOperationMetric(input: RecordBrowserOperationInput): void {
  const durationMs = Math.max(0, Math.round(input.durationMs));
  const stats = operationTable[input.operation];
  stats.count += 1;
  stats.totalMs += durationMs;
  stats.lastMs = durationMs;
  stats.maxMs = Math.max(stats.maxMs, durationMs);
  if (input.ok) {
    stats.ok += 1;
  } else {
    stats.failFast += 1;
    failFastTotal += 1;
    if (input.reason) {
      failFastCounters[input.reason] += 1;
    }
  }
  metricsUpdatedAt = Date.now();
  emitOperationSpan(input, durationMs);
}

/** 读取指标快照（深拷贝，调用方可安全序列化对比） */
export function getBrowserMetricsSnapshot(): BrowserMetricsSnapshot {
  const operations = {} as Record<BrowserMetricOperation, BrowserOperationMetrics>;
  for (const operation of OPERATIONS) {
    operations[operation] = { ...operationTable[operation] };
  }
  const byReason = {} as Record<BrowserMetricFailFastReason, number>;
  for (const reason of FAIL_FAST_REASONS) {
    byReason[reason] = failFastCounters[reason];
  }
  return {
    since: metricsSince,
    updatedAt: metricsUpdatedAt,
    operations,
    failFast: { total: failFastTotal, byReason },
  };
}

/** 清空指标（测试与基线重采使用，生产退出无需调用） */
export function resetBrowserMetrics(): void {
  for (const operation of OPERATIONS) {
    operationTable[operation] = createOperationMetrics();
  }
  for (const reason of FAIL_FAST_REASONS) {
    failFastCounters[reason] = 0;
  }
  failFastTotal = 0;
  metricsSince = Date.now();
  metricsUpdatedAt = metricsSince;
}
