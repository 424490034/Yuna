/**
 * perfWatchdogCore — 主进程性能 P95 看门狗核心。
 *
 * 口径：
 * - 启动/RPC/索引/LSP 按 P95 判定；heap/handles 按最新采样值判定；
 * - 全部指标复用有界分位窗口，长会话不产生无界内存；
 * - 告警按「指标 + 判定方式」冷却去重，冷却期内的超限只累计抑制次数，不重复上报；
 * - 时间源与定时器均可注入，定时器必须 unref，避免阻塞主进程退出。
 */

import { PerfPercentileWindow, type PerfPercentileSnapshot } from './perfPercentileWindow';
import {
  formatDimensionKey,
  isOverviewExcluded,
  type PerfSampleDimensions,
} from './perfDimensions';
import { PerfSamplingGovernor } from './perfSamplingGovernor';
import type { PerfSamplingConfig, PerfSamplingStats } from './perfSamplingGovernorTypes';

/** 指标清单（eventloop=主进程事件循环延迟 P95；rendererHeap/rendererNodes=渲染进程内存遥测最新值） */
export const PERF_METRIC_NAMES = [
  'startup',
  'rpc',
  'index',
  'lsp',
  'heap',
  'handles',
  'eventloop',
  'rendererHeap',
  'rendererNodes',
] as const;

/** 指标名 */
export type PerfMetricName = (typeof PERF_METRIC_NAMES)[number];

/** 阈值判定方式 */
export type PerfThresholdMode = 'p95' | 'latest';

/** 指标单位 */
export type PerfMetricUnit = 'ms' | 'bytes' | 'count';

/** 告警级别 */
export type PerfAlertSeverity = 'warn' | 'critical';

/** 单指标阈值配置 */
export interface PerfMetricThreshold {
  /** 阈值上限 */
  limit: number;
  /** 判定方式 */
  mode: PerfThresholdMode;
  /** 告警级别 */
  severity?: PerfAlertSeverity;
  /** 单位 */
  unit?: PerfMetricUnit;
  /** 触发告警前的最小样本数 */
  minSamples?: number;
}

/** 阈值表 */
export type PerfThresholdTable = Record<PerfMetricName, PerfMetricThreshold>;

/** 阈值覆盖项 */
export type PerfThresholdOverrides = Partial<Record<PerfMetricName, Partial<PerfMetricThreshold>>>;

/** 默认告警冷却（5 分钟） */
export const DEFAULT_PERF_COOLDOWN_MS = 5 * 60 * 1000;

/** 默认运行时采样间隔（30 秒） */
export const DEFAULT_PERF_SAMPLE_INTERVAL_MS = 30 * 1000;

/** 默认维度窗口上限（维度标签已归一化，仍设上限兜底防高基数） */
export const DEFAULT_MAX_PERF_DIMENSION_WINDOWS = 256;

/** 默认最近告警保留条数（快照只暴露有界尾部） */
export const DEFAULT_MAX_PERF_RECENT_ALERTS = 20;

/** P95 指标的最小观察样本数：不足时界面显示「观察中」，避免小样本 P95 直接被当作可靠告警 */
export const PERF_P95_OBSERVATION_MIN_SAMPLES = 20;

/** 下载维度默认预算放大上限（毫秒） */
export const DEFAULT_DOWNLOAD_DIMENSION_LIMIT_MS = 60 * 1000;

/** 批量 Git 维度默认预算放大上限（毫秒） */
export const DEFAULT_GIT_DIMENSION_LIMIT_MS = 10 * 1000;

/** 重操作 LSP 维度默认预算（毫秒） */
export const DEFAULT_HEAVY_LSP_DIMENSION_LIMIT_MS = 3 * 1000;

/** 大根索引维度默认预算（毫秒） */
export const DEFAULT_LARGE_INDEX_DIMENSION_LIMIT_MS = 6 * 1000;

/** 中根索引维度默认预算（毫秒） */
export const DEFAULT_MEDIUM_INDEX_DIMENSION_LIMIT_MS = 3 * 1000;

/** 默认阈值表 */
export const DEFAULT_PERF_THRESHOLDS: PerfThresholdTable = {
  startup: { limit: 2_500, mode: 'p95', severity: 'warn', unit: 'ms', minSamples: 1 },
  rpc: { limit: 120, mode: 'p95', severity: 'warn', unit: 'ms', minSamples: 1 },
  index: { limit: 1_500, mode: 'p95', severity: 'warn', unit: 'ms', minSamples: 1 },
  lsp: { limit: 300, mode: 'p95', severity: 'warn', unit: 'ms', minSamples: 1 },
  heap: { limit: 1_610_612_736, mode: 'latest', severity: 'critical', unit: 'bytes', minSamples: 1 },
  handles: { limit: 2_048, mode: 'latest', severity: 'warn', unit: 'count', minSamples: 1 },
  // info 事件循环延迟 P95 > 200ms 视为可感阻塞（空闲期应接近 0；7.7s 级阻塞会显著越限）
  eventloop: { limit: 200, mode: 'p95', severity: 'warn', unit: 'ms', minSamples: 1 },
  // info 渲染进程 JS 堆（usedJSHeapSize）最新值：1.5GB 预警（渲染进程 max-old-space-size=8192）
  rendererHeap: { limit: 1_610_612_736, mode: 'latest', severity: 'warn', unit: 'bytes', minSamples: 1 },
  // info 渲染进程 DOM 节点数最新值：20 万节点预警（有界窗口仅保留最近样本）
  rendererNodes: { limit: 200_000, mode: 'latest', severity: 'warn', unit: 'count', minSamples: 1 },
};

/** 单指标阈值判定结果 */
export interface PerfThresholdEvaluation {
  /** 指标名 */
  metric: PerfMetricName;
  /** 维度键（总览判定为空） */
  dimension?: string;
  /** 判定方式 */
  mode: PerfThresholdMode;
  /** 分位快照 */
  window: PerfPercentileSnapshot;
  /** 最新值 */
  latest: number;
  /** 实际参与判定的值（P95 或最新值） */
  observed: number;
  /** 分位窗口 P95 */
  p95: number;
  /** 阈值上限 */
  limit: number;
  /** 单位 */
  unit: PerfMetricUnit;
  /** 告警级别 */
  severity: PerfAlertSeverity;
  /** 样本数 */
  sampleCount: number;
  /** 是否超阈值 */
  exceeded: boolean;
}

/** 结构化性能告警 */
export interface PerfAlert {
  /** 指标名 */
  metric: PerfMetricName;
  /** 维度键（总览告警为空） */
  dimension?: string;
  /** 判定方式 */
  mode: PerfThresholdMode;
  /** 告警级别 */
  severity: PerfAlertSeverity;
  /** 实际参与判定的值 */
  value: number;
  /** 阈值 */
  threshold: number;
  /** P95（仅 P95 指标有意义） */
  p95: number;
  /** 最新值 */
  latest: number;
  /** 单位 */
  unit: PerfMetricUnit;
  /** 样本数 */
  sampleCount: number;
  /** 告警时间戳 */
  at: number;
  /** 冷却期内被抑制的次数 */
  suppressed: number;
  /** 人类可读说明 */
  message: string;
}

/** 冷却期内被抑制的告警明细（有界尾部，便于排查被折叠的重复超限） */
export interface PerfSuppressionEvent {
  /** 抑制发生时间戳 */
  at: number;
  /** 指标名 */
  metric: PerfMetricName;
  /** 维度键（总览抑制为空） */
  dimension?: string;
  /** 判定方式 */
  mode: PerfThresholdMode;
  /** 参与判定的值 */
  value: number;
  /** 阈值 */
  threshold: number;
  /** 单位 */
  unit: PerfMetricUnit;
}

/** 单指标快照 */
export interface PerfMetricSnapshot extends PerfPercentileSnapshot {
  /** 指标名 */
  metric: PerfMetricName;
  /** 最新值 */
  latest: number;
  /** 判定方式 */
  mode: PerfThresholdMode;
  /** 阈值 */
  limit: number;
  /** 单位 */
  unit: PerfMetricUnit;
  /** 最小样本数 */
  minSamples: number;
  /** 当前是否超阈值 */
  exceeded: boolean;
  /** 冷却期内被抑制的告警次数 */
  suppressed: number;
  /** 最近一次告警时间戳（无则 null） */
  lastAlertAt: number | null;
  /** 样本数是否达到观察门槛（P95 指标需 ≥20 个样本；latest 指标按 minSamples） */
  sampleSufficient: boolean;
  /** 分位窗口容量 */
  windowCapacity: number;
  /** 最近一次写入样本的时间戳（无则 null） */
  lastSampleAt: number | null;
  /** 超出当前阈值的样本数（慢样本） */
  slowSampleCount: number;
}

/** 单维度快照 */
export interface PerfDimensionSnapshot extends PerfMetricSnapshot {
  /** 维度键 */
  dimension: string;
  /** 维度标签 */
  labels: PerfSampleDimensions;
}

/** 看门狗快照 */
export interface PerfWatchdogSnapshot {
  /** 采样时间戳 */
  capturedAt: number;
  /** 告警冷却时长 */
  cooldownMs: number;
  /** 分位窗口容量（总览与分维同口径） */
  windowCapacity: number;
  /** 各指标总览快照 */
  metrics: Record<PerfMetricName, PerfMetricSnapshot>;
  /** 各维度快照（键为有界维度键） */
  dimensions: Record<string, PerfDimensionSnapshot>;
  /** 最近告警（有界，按时间先后） */
  recentAlerts: PerfAlert[];
  /** 最近冷却抑制明细（有界，按时间先后） */
  recentSuppressions: PerfSuppressionEvent[];
  /** 运行时采样节流与丢弃统计 */
  sampling: PerfSamplingStats;
}

/** 看门狗窗口内的原始采样（按写入顺序；用于导出 JSON/CSV） */
export interface PerfWatchdogRawSamples {
  /** 采样时间戳 */
  capturedAt: number;
  /** 各总览指标的窗口原始值（空窗口缺省） */
  metrics: Partial<Record<PerfMetricName, number[]>>;
  /** 各维度键的窗口原始值 */
  dimensions: Record<string, number[]>;
}

/** 运行时资源采样结果 */
export interface PerfRuntimeSample {
  /** 堆使用字节数 */
  heapUsedBytes: number;
  /** 活动句柄数 */
  handleCount: number;
  /** 事件循环延迟采样（毫秒；监视器未就绪时缺省） */
  eventLoopDelayMs?: number;
}

/** 定时器句柄（支持 unref） */
export interface PerfTimerHandle {
  /** 解除对事件循环的引用 */
  unref?: () => void;
}

/** 定时器宿主（便于测试注入） */
export interface PerfTimerHost {
  /** 创建周期定时器 */
  setInterval: (handler: () => void, intervalMs: number) => PerfTimerHandle;
  /** 清理周期定时器 */
  clearInterval: (handle: PerfTimerHandle) => void;
}

/** 告警日志出口 */
export interface PerfAlertLogger {
  /** 输出告警日志 */
  warn: (message: string, meta: PerfAlert) => void;
}

/** 看门狗选项 */
export interface PerfWatchdogOptions {
  /** 阈值覆盖 */
  thresholds?: PerfThresholdOverrides;
  /** 维度阈值覆盖（键为有界维度键） */
  dimensionThresholds?: Record<string, Partial<PerfMetricThreshold>>;
  /** 维度窗口上限（默认 128） */
  maxDimensionWindows?: number;
  /** 最近告警保留条数（默认 20） */
  maxRecentAlerts?: number;
  /** 分位窗口容量 */
  windowCapacity?: number;
  /** 告警冷却时长 */
  cooldownMs?: number;
  /** 运行时采样间隔 */
  sampleIntervalMs?: number;
  /** 采样降频、过期丢弃与失败阈值配置 */
  sampling?: PerfSamplingConfig;
  /** 时间源注入 */
  now?: () => number;
  /** 定时器注入 */
  timers?: PerfTimerHost;
  /** 运行时资源采样注入 */
  sampleRuntime?: () => PerfRuntimeSample;
  /** 事件循环延迟采样注入（周期 tick 并入同一次采样；返回 undefined 跳过本窗） */
  sampleEventLoop?: () => number | undefined;
  /** 告警回调 */
  onAlert?: (alert: PerfAlert) => void;
  /** 告警日志 */
  logger?: PerfAlertLogger;
}

/** 维度窗口条目 */
interface PerfDimensionWindowEntry {
  /** 维度键 */
  key: string;
  /** 指标名 */
  metric: PerfMetricName;
  /** 维度标签 */
  labels: PerfSampleDimensions;
  /** 有界分位窗口 */
  window: PerfPercentileWindow;
}

/** LSP 重操作集合（默认放宽阈值，避免长尾误报） */
const HEAVY_LSP_OPERATIONS = new Set(['references', 'workspace-symbol', 'code-action', 'rename']);

/**
 * 按维度对基础阈值做默认放大，仅抬升噪声维度上限，不改变总览阈值。
 * @param base 基础阈值
 * @param metric 指标名
 * @param labels 维度标签
 */
function tuneDimensionThreshold(
  base: PerfMetricThreshold,
  metric: PerfMetricName,
  labels: PerfSampleDimensions,
): PerfMetricThreshold {
  if (metric === 'rpc' && labels.ioClass === 'download') {
    return { ...base, limit: Math.max(base.limit, DEFAULT_DOWNLOAD_DIMENSION_LIMIT_MS) };
  }
  if (metric === 'rpc' && labels.ioClass === 'git') {
    return { ...base, limit: Math.max(base.limit, DEFAULT_GIT_DIMENSION_LIMIT_MS) };
  }
  if (
    metric === 'lsp' &&
    labels.operation !== undefined &&
    HEAVY_LSP_OPERATIONS.has(labels.operation)
  ) {
    return { ...base, limit: Math.max(base.limit, DEFAULT_HEAVY_LSP_DIMENSION_LIMIT_MS) };
  }
  if (metric === 'index' && labels.rootScale === 'large') {
    return { ...base, limit: Math.max(base.limit, DEFAULT_LARGE_INDEX_DIMENSION_LIMIT_MS) };
  }
  if (metric === 'index' && labels.rootScale === 'medium') {
    return { ...base, limit: Math.max(base.limit, DEFAULT_MEDIUM_INDEX_DIMENSION_LIMIT_MS) };
  }
  return base;
}

/** 合并阈值表 */
function mergeThresholds(overrides?: PerfThresholdOverrides): PerfThresholdTable {
  const merged: Partial<Record<PerfMetricName, PerfMetricThreshold>> = {};
  for (const metric of PERF_METRIC_NAMES) {
    merged[metric] = { ...DEFAULT_PERF_THRESHOLDS[metric], ...overrides?.[metric] };
  }
  return merged as PerfThresholdTable;
}

/** 默认定时器宿主 */
const DEFAULT_TIMER_HOST: PerfTimerHost = {
  setInterval: (handler, intervalMs) =>
    setInterval(handler, intervalMs) as unknown as PerfTimerHandle,
  clearInterval: (handle) => clearInterval(handle as ReturnType<typeof setInterval>),
};

/** 读取进程运行时资源（heap 与活动句柄） */
export function readProcessRuntimeSample(): PerfRuntimeSample {
  const memory = process.memoryUsage();
  const resources = process.getActiveResourcesInfo();
  return {
    heapUsedBytes: memory.heapUsed,
    handleCount: Array.isArray(resources) ? resources.length : 0,
  };
}

/** 格式化数值用于告警文案 */
function formatValue(value: number): string {
  const rounded = Number.isInteger(value) ? value : Number(value.toFixed(2));
  return String(rounded);
}

/** 构造告警冷却键：总览用指标名，维度用有界维度键 */
function buildAlertKey(target: string, mode: PerfThresholdMode): string {
  return `${target}:${mode}`;
}

/** 性能看门狗 */
export class PerfWatchdog {
  /** 各指标有界窗口 */
  private readonly windows = new Map<PerfMetricName, PerfPercentileWindow>();
  /** 各维度有界窗口（键为归一化维度键） */
  private readonly dimensionWindows = new Map<string, PerfDimensionWindowEntry>();
  /** 阈值表 */
  private readonly thresholds: PerfThresholdTable;
  /** 维度阈值覆盖 */
  private readonly dimensionThresholds: Record<string, Partial<PerfMetricThreshold>>;
  /** 维度窗口上限 */
  private readonly maxDimensionWindows: number;
  /** 最近告警保留条数 */
  private readonly maxRecentAlerts: number;
  /** 维度窗口容量 */
  private readonly windowCapacity?: number;
  /** 告警冷却时长 */
  private readonly cooldownMs: number;
  /** 运行时采样间隔 */
  private readonly sampleIntervalMs: number;
  /** 运行时采样节流器 */
  private readonly samplingGovernor: PerfSamplingGovernor;
  /** 时间源 */
  private readonly now: () => number;
  /** 定时器宿主 */
  private readonly timers: PerfTimerHost;
  /** 运行时资源采样 */
  private readonly runtimeSampler: () => PerfRuntimeSample;
  /** 事件循环延迟采样 */
  private readonly eventLoopSampler: (() => number | undefined) | null;
  /** 告警监听器 */
  private readonly listeners = new Set<(alert: PerfAlert) => void>();
  /** 各判定键最近告警时间 */
  private readonly lastAlertAt = new Map<string, number>();
  /** 各判定键冷却期抑制次数 */
  private readonly suppressedCounts = new Map<string, number>();
  /** 各判定键最近样本时间戳（总览用指标名，维度用维度键） */
  private readonly lastSampleAt = new Map<string, number>();
  /** 最近告警有界尾部 */
  private readonly recentAlerts: PerfAlert[] = [];
  /** 最近冷却抑制有界尾部 */
  private readonly recentSuppressions: PerfSuppressionEvent[] = [];
  /** 当前定时器句柄 */
  private timerHandle: PerfTimerHandle | null = null;
  /** 告警日志出口 */
  private readonly logger?: PerfAlertLogger;

  constructor(options: PerfWatchdogOptions = {}) {
    this.thresholds = mergeThresholds(options.thresholds);
    this.dimensionThresholds = options.dimensionThresholds ?? {};
    this.maxDimensionWindows = Math.max(
      0,
      Math.floor(options.maxDimensionWindows ?? DEFAULT_MAX_PERF_DIMENSION_WINDOWS),
    );
    this.maxRecentAlerts = Math.max(
      0,
      Math.floor(options.maxRecentAlerts ?? DEFAULT_MAX_PERF_RECENT_ALERTS),
    );
    this.windowCapacity = options.windowCapacity ?? undefined;
    this.cooldownMs = Math.max(0, options.cooldownMs ?? DEFAULT_PERF_COOLDOWN_MS);
    this.sampleIntervalMs = Math.max(1, options.sampleIntervalMs ?? DEFAULT_PERF_SAMPLE_INTERVAL_MS);
    this.samplingGovernor = new PerfSamplingGovernor({
      sampleIntervalMs: this.sampleIntervalMs,
      ...options.sampling,
    });
    this.now = options.now ?? Date.now;
    this.timers = options.timers ?? DEFAULT_TIMER_HOST;
    this.runtimeSampler = options.sampleRuntime ?? readProcessRuntimeSample;
    this.eventLoopSampler = options.sampleEventLoop ?? null;
    this.logger = options.logger;
    for (const metric of PERF_METRIC_NAMES) {
      this.windows.set(metric, new PerfPercentileWindow(this.windowCapacity));
    }
    if (options.onAlert) {
      this.listeners.add(options.onAlert);
    }
  }

  /**
   * 记录一条指标样本；非有限值或负值被忽略。
   * 传入维度时同时写入有界维度窗口；下载与批量 Git 只落维度窗口，保留普通交互总览。
   * @param metric 指标名
   * @param value 样本值
   * @param dimensions 维度标签（可选，内部归一化）
   */
  record(
    metric: PerfMetricName,
    value: number,
    dimensions?: PerfSampleDimensions,
  ): PerfThresholdEvaluation {
    const dimensionKey = dimensions ? formatDimensionKey(metric, dimensions) : null;
    const skipOverview = dimensions !== undefined && isOverviewExcluded(metric, dimensions);
    const window = this.windows.get(metric);
    let overall: PerfThresholdEvaluation;
    if (!skipOverview && window?.record(value)) {
      this.lastSampleAt.set(metric, this.now());
      overall = this.evaluate(metric);
      if (overall.exceeded) {
        this.emitAlert(overall);
      }
    } else {
      overall = this.evaluate(metric);
    }
    if (dimensionKey && dimensions) {
      const entry = this.ensureDimensionWindow(metric, dimensionKey, dimensions);
      if (entry?.window.record(value)) {
        this.lastSampleAt.set(entry.key, this.now());
        const evaluation = this.evaluateDimensionEntry(entry);
        if (evaluation.exceeded) {
          this.emitAlert(evaluation);
        }
      }
    }
    return overall;
  }

  /**
   * 判定指定指标当前是否超阈值。
   * @param metric 指标名
   */
  evaluate(metric: PerfMetricName): PerfThresholdEvaluation {
    return this.buildEvaluation(
      metric,
      this.windows.get(metric),
      this.thresholds[metric],
      undefined,
    );
  }

  /**
   * 判定指定维度当前是否超阈值。
   * @param dimensionKey 有界维度键
   */
  evaluateDimension(dimensionKey: string): PerfThresholdEvaluation | null {
    const entry = this.dimensionWindows.get(dimensionKey);
    if (!entry) {
      return null;
    }
    return this.evaluateDimensionEntry(entry);
  }

  /** 读取指标当前样本数 */
  getSampleCount(metric: PerfMetricName): number {
    return this.windows.get(metric)?.size ?? 0;
  }

  /** 读取维度当前样本数 */
  getDimensionSampleCount(dimensionKey: string): number {
    return this.dimensionWindows.get(dimensionKey)?.window.size ?? 0;
  }

  /** 读取维度窗口数（用于校验有界性） */
  getDimensionWindowCount(): number {
    return this.dimensionWindows.size;
  }

  /** 读取指标最新样本值 */
  getLatestValue(metric: PerfMetricName): number {
    return this.windows.get(metric)?.latest() ?? 0;
  }

  /**
   * 记录一次运行时资源采样（heap + handles；事件循环延迟由周期 tick 经 eventLoopSampler 并入）。
   */
  sampleRuntimeStats(): PerfRuntimeSample {
    const sample = this.runtimeSampler();
    this.recordRuntimeSample(sample);
    return sample;
  }

  /** 读取运行时采样节流统计（降频/丢弃/失败可观测） */
  getSamplingStats(): PerfSamplingStats {
    return this.samplingGovernor.snapshot();
  }

  /** 启动看门狗：立即采样一次并安装 unref 周期定时器 */
  start(): boolean {
    if (this.timerHandle) {
      return false;
    }
    this.runSamplingTick();
    const handle = this.timers.setInterval(() => this.runSamplingTick(), this.sampleIntervalMs);
    handle.unref?.();
    this.timerHandle = handle;
    return true;
  }

  /** 停止看门狗并清理周期定时器 */
  stop(): boolean {
    if (!this.timerHandle) {
      return false;
    }
    this.timers.clearInterval(this.timerHandle);
    this.timerHandle = null;
    return true;
  }

  /** 是否运行中 */
  isRunning(): boolean {
    return this.timerHandle !== null;
  }

  /** 订阅告警；返回取消订阅函数 */
  onAlert(listener: (alert: PerfAlert) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** 生成看门狗快照（总览 + 分维 + 有界最近告警） */
  snapshot(): PerfWatchdogSnapshot {
    const metrics: Partial<Record<PerfMetricName, PerfMetricSnapshot>> = {};
    for (const metric of PERF_METRIC_NAMES) {
      const threshold = this.thresholds[metric];
      const window = this.windows.get(metric);
      const snapshot = window?.snapshot() ?? { count: 0, min: 0, max: 0, p50: 0, p95: 0, p99: 0 };
      const latest = window?.latest() ?? 0;
      const key = buildAlertKey(metric, threshold.mode);
      metrics[metric] = {
        ...snapshot,
        metric,
        latest,
        mode: threshold.mode,
        limit: threshold.limit,
        unit: threshold.unit ?? (threshold.mode === 'p95' ? 'ms' : 'count'),
        minSamples: Math.max(1, threshold.minSamples ?? 1),
        exceeded: this.isSnapshotExceeded(snapshot, latest, threshold),
        sampleSufficient: this.isSampleSufficient(threshold, snapshot.count),
        windowCapacity: window?.capacity ?? 0,
        lastSampleAt: this.lastSampleAt.get(metric) ?? null,
        slowSampleCount: this.countSlowSamples(window, threshold.limit),
        suppressed: this.suppressedCounts.get(key) ?? 0,
        lastAlertAt: this.lastAlertAt.get(key) ?? null,
      };
    }
    const dimensions: Record<string, PerfDimensionSnapshot> = {};
    for (const entry of this.dimensionWindows.values()) {
      const snapshot = entry.window.snapshot();
      const threshold = this.resolveDimensionThreshold(entry);
      const latest = entry.window.latest();
      const key = buildAlertKey(entry.key, threshold.mode);
      dimensions[entry.key] = {
        ...snapshot,
        dimension: entry.key,
        labels: { ...entry.labels },
        metric: entry.metric,
        latest,
        mode: threshold.mode,
        limit: threshold.limit,
        unit: threshold.unit ?? (threshold.mode === 'p95' ? 'ms' : 'count'),
        minSamples: Math.max(1, threshold.minSamples ?? 1),
        exceeded: this.isSnapshotExceeded(snapshot, latest, threshold),
        sampleSufficient: this.isSampleSufficient(threshold, snapshot.count),
        windowCapacity: entry.window.capacity,
        lastSampleAt: this.lastSampleAt.get(entry.key) ?? null,
        slowSampleCount: this.countSlowSamples(entry.window, threshold.limit),
        suppressed: this.suppressedCounts.get(key) ?? 0,
        lastAlertAt: this.lastAlertAt.get(key) ?? null,
      };
    }
    return {
      capturedAt: this.now(),
      cooldownMs: this.cooldownMs,
      windowCapacity: this.windows.get('rpc')?.capacity ?? 0,
      metrics: metrics as Record<PerfMetricName, PerfMetricSnapshot>,
      dimensions,
      recentAlerts: this.recentAlerts.map((alert) => ({ ...alert })),
      recentSuppressions: this.recentSuppressions.map((event) => ({ ...event })),
      sampling: this.samplingGovernor.snapshot(),
    };
  }

  /** 导出窗口内原始采样：各总览指标与各维度的有界样本数组（按写入顺序） */
  exportRawSamples(): PerfWatchdogRawSamples {
    const metrics: Partial<Record<PerfMetricName, number[]>> = {};
    for (const metric of PERF_METRIC_NAMES) {
      const window = this.windows.get(metric);
      if (window && window.size > 0) {
        metrics[metric] = window.readSamples();
      }
    }
    const dimensions: Record<string, number[]> = {};
    for (const [key, entry] of this.dimensionWindows) {
      if (entry.window.size > 0) {
        dimensions[key] = entry.window.readSamples();
      }
    }
    return { capturedAt: this.now(), metrics, dimensions };
  }

  /** 清空全部窗口与冷却状态（保留定时器状态） */
  resetMetrics(): void {
    for (const window of this.windows.values()) {
      window.clear();
    }
    this.dimensionWindows.clear();
    this.lastAlertAt.clear();
    this.suppressedCounts.clear();
    this.lastSampleAt.clear();
    this.recentAlerts.length = 0;
    this.recentSuppressions.length = 0;
    this.samplingGovernor.reset();
  }

  /** 依据快照与阈值计算当前是否超限 */
  private isSnapshotExceeded(
    snapshot: PerfPercentileSnapshot,
    latest: number,
    threshold: PerfMetricThreshold,
  ): boolean {
    const observed = threshold.mode === 'p95' ? snapshot.p95 : latest;
    const minSamples = Math.max(1, threshold.minSamples ?? 1);
    return snapshot.count >= minSamples && observed > threshold.limit;
  }

  /** 样本数是否达到观察门槛：P95 指标至少 20 个样本才算可判定（否则 UI 显示观察中） */
  private isSampleSufficient(threshold: PerfMetricThreshold, sampleCount: number): boolean {
    const minSamples = Math.max(1, threshold.minSamples ?? 1);
    const required =
      threshold.mode === 'p95'
        ? Math.max(minSamples, PERF_P95_OBSERVATION_MIN_SAMPLES)
        : minSamples;
    return sampleCount >= required;
  }

  /** 统计窗口内超出阈值的慢样本数量 */
  private countSlowSamples(window: PerfPercentileWindow | undefined, limit: number): number {
    if (!window) {
      return 0;
    }
    let count = 0;
    for (const value of window.readSamples()) {
      if (value > limit) {
        count += 1;
      }
    }
    return count;
  }

  /** 构造阈值判定结果 */
  private buildEvaluation(
    metric: PerfMetricName,
    window: PerfPercentileWindow | undefined,
    threshold: PerfMetricThreshold,
    dimensionKey: string | undefined,
  ): PerfThresholdEvaluation {
    const snapshot = window?.snapshot() ?? { count: 0, min: 0, max: 0, p50: 0, p95: 0, p99: 0 };
    const latest = window?.latest() ?? 0;
    const observed = threshold.mode === 'p95' ? snapshot.p95 : latest;
    const minSamples = Math.max(1, threshold.minSamples ?? 1);
    return {
      metric,
      ...(dimensionKey ? { dimension: dimensionKey } : {}),
      mode: threshold.mode,
      window: snapshot,
      latest,
      observed,
      p95: snapshot.p95,
      limit: threshold.limit,
      unit: threshold.unit ?? (threshold.mode === 'p95' ? 'ms' : 'count'),
      severity: threshold.severity ?? 'warn',
      sampleCount: snapshot.count,
      exceeded: snapshot.count >= minSamples && observed > threshold.limit,
    };
  }

  /** 写入有界最近告警，超出上限淘汰最旧条目 */
  private pushRecentAlert(alert: PerfAlert): void {
    if (this.maxRecentAlerts <= 0) {
      return;
    }
    this.recentAlerts.push(alert);
    if (this.recentAlerts.length > this.maxRecentAlerts) {
      this.recentAlerts.splice(0, this.recentAlerts.length - this.maxRecentAlerts);
    }
  }

  /** 写入一条有界冷却抑制明细，超出上限淘汰最旧条目 */
  private pushRecentSuppression(evaluation: PerfThresholdEvaluation, at: number): void {
    if (this.maxRecentAlerts <= 0) {
      return;
    }
    this.recentSuppressions.push({
      at,
      metric: evaluation.metric,
      ...(evaluation.dimension ? { dimension: evaluation.dimension } : {}),
      mode: evaluation.mode,
      value: evaluation.observed,
      threshold: evaluation.limit,
      unit: evaluation.unit,
    });
    if (this.recentSuppressions.length > this.maxRecentAlerts) {
      this.recentSuppressions.splice(0, this.recentSuppressions.length - this.maxRecentAlerts);
    }
  }

  /** 判定维度窗口条目是否超阈值 */
  private evaluateDimensionEntry(entry: PerfDimensionWindowEntry): PerfThresholdEvaluation {
    return this.buildEvaluation(
      entry.metric,
      entry.window,
      this.resolveDimensionThreshold(entry),
      entry.key,
    );
  }

  /** 解析维度阈值：基础阈值 → 默认维度调优 → 显式维度覆盖 */
  private resolveDimensionThreshold(entry: PerfDimensionWindowEntry): PerfMetricThreshold {
    const tuned = tuneDimensionThreshold(this.thresholds[entry.metric], entry.metric, entry.labels);
    const override = this.dimensionThresholds[entry.key];
    return override ? { ...tuned, ...override } : tuned;
  }

  /** 获取或创建维度窗口；超过上限时只保留总览，避免高基数 */
  private ensureDimensionWindow(
    metric: PerfMetricName,
    key: string,
    labels: PerfSampleDimensions,
  ): PerfDimensionWindowEntry | null {
    const existing = this.dimensionWindows.get(key);
    if (existing) {
      return existing;
    }
    if (this.dimensionWindows.size >= this.maxDimensionWindows) {
      return null;
    }
    const entry: PerfDimensionWindowEntry = {
      key,
      metric,
      labels: { ...labels },
      window: new PerfPercentileWindow(this.windowCapacity),
    };
    this.dimensionWindows.set(key, entry);
    return entry;
  }

  /** 写入运行时资源样本（heap + handles + eventloop） */
  private recordRuntimeSample(sample: PerfRuntimeSample): void {
    this.record('heap', sample.heapUsedBytes);
    this.record('handles', sample.handleCount);
    if (sample.eventLoopDelayMs !== undefined) {
      this.record('eventloop', sample.eventLoopDelayMs);
    }
  }

  /** 执行一次受节流的采样 tick：跳过/丢弃不写窗口，异常只计数不上抛 */
  private runSamplingTick(): void {
    const now = this.now();
    const decision = this.samplingGovernor.beginTick(now);
    if (decision.kind !== 'sample') {
      return;
    }
    try {
      // info 事件循环延迟并入同一次采样（监视器未就绪/窗口样本不足时 undefined 跳过）
      const delayMs = this.eventLoopSampler ? this.eventLoopSampler() : undefined;
      this.recordRuntimeSample({ ...this.runtimeSampler(), ...(delayMs !== undefined ? { eventLoopDelayMs: delayMs } : {}) });
      this.samplingGovernor.recordSuccess(now);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.samplingGovernor.recordFailure(now, message);
    }
  }

  /** 按冷却策略发出结构化告警 */
  private emitAlert(evaluation: PerfThresholdEvaluation): void {
    const key = buildAlertKey(evaluation.dimension ?? evaluation.metric, evaluation.mode);
    const now = this.now();
    const lastAt = this.lastAlertAt.get(key);
    if (lastAt !== undefined && now - lastAt < this.cooldownMs) {
      this.suppressedCounts.set(key, (this.suppressedCounts.get(key) ?? 0) + 1);
      this.pushRecentSuppression(evaluation, now);
      return;
    }
    const suppressed = this.suppressedCounts.get(key) ?? 0;
    this.suppressedCounts.set(key, 0);
    this.lastAlertAt.set(key, now);
    const modeLabel = evaluation.mode === 'p95' ? 'P95' : '当前值';
    const suppressedLabel = suppressed > 0 ? `（冷却期内已抑制 ${suppressed} 次）` : '';
    const dimensionLabel = evaluation.dimension ? ` ${evaluation.dimension}` : '';
    const alert: PerfAlert = {
      metric: evaluation.metric,
      ...(evaluation.dimension ? { dimension: evaluation.dimension } : {}),
      mode: evaluation.mode,
      severity: evaluation.severity,
      value: evaluation.observed,
      threshold: evaluation.limit,
      p95: evaluation.window.p95,
      latest: evaluation.latest,
      unit: evaluation.unit,
      sampleCount: evaluation.sampleCount,
      at: now,
      suppressed,
      message: `[perf-watchdog] ${evaluation.metric}${dimensionLabel} ${modeLabel}=${formatValue(
        evaluation.observed,
      )}${evaluation.unit === 'ms' ? 'ms' : ''} 超阈值 ${formatValue(evaluation.limit)}${
        evaluation.unit === 'ms' ? 'ms' : ''
      }${suppressedLabel}`,
    };
    this.pushRecentAlert(alert);
    this.logger?.warn(alert.message, alert);
    for (const listener of [...this.listeners]) {
      try {
        listener(alert);
      } catch {
        /* 单个监听器异常不影响其他监听器 */
      }
    }
  }
}
