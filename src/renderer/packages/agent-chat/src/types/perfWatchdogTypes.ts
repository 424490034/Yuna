/** 性能看门狗诊断视图类型（对应主进程快照契约） */

/** 指标单位 */
export type PerfMetricUnit = 'ms' | 'bytes' | 'count';

/** 阈值判定方式 */
export type PerfThresholdMode = 'p95' | 'latest';

/** 告警级别 */
export type PerfAlertSeverity = 'warn' | 'critical';

/** 指标快照视图（总览/分维共用） */
export interface PerfWatchdogMetricView {
  /** 指标名 */
  metric: string;
  /** 样本数 */
  count: number;
  /** 最小值 */
  min: number;
  /** 最大值 */
  max: number;
  /** P50 */
  p50: number;
  /** P95 */
  p95: number;
  /** P99 */
  p99: number;
  /** 最新值 */
  latest: number;
  /** 判定方式 */
  mode: PerfThresholdMode;
  /** 阈值上限 */
  limit: number;
  /** 单位 */
  unit: PerfMetricUnit;
  /** 触发告警前最小样本数 */
  minSamples: number;
  /** 当前是否超阈值 */
  exceeded: boolean;
  /** 冷却期抑制次数 */
  suppressed: number;
  /** 最近告警时间戳 */
  lastAlertAt: number | null;
  /** 样本数是否达到观察门槛（旧快照缺省时由渲染层按 count 兜底推导） */
  sampleSufficient?: boolean;
  /** 分位窗口容量（旧快照可能缺省） */
  windowCapacity?: number;
  /** 最近一次写入样本的时间戳 */
  lastSampleAt?: number | null;
  /** 超出阈值的慢样本数 */
  slowSampleCount?: number;
}

/** 维度快照视图 */
export interface PerfWatchdogDimensionView extends PerfWatchdogMetricView {
  /** 有界维度键 */
  dimension: string;
  /** 维度标签 */
  labels: Record<string, string | boolean | undefined>;
}

/** 最近告警视图 */
export interface PerfWatchdogAlertView {
  /** 指标名 */
  metric: string;
  /** 维度键 */
  dimension?: string;
  /** 判定方式 */
  mode: PerfThresholdMode;
  /** 告警级别 */
  severity: PerfAlertSeverity;
  /** 参与判定的值 */
  value: number;
  /** 阈值 */
  threshold: number;
  /** P95 */
  p95: number;
  /** 最新值 */
  latest: number;
  /** 单位 */
  unit: PerfMetricUnit;
  /** 样本数 */
  sampleCount: number;
  /** 告警时间戳 */
  at: number;
  /** 冷却期抑制次数 */
  suppressed: number;
  /** 人类可读说明 */
  message: string;
}

/** 冷却期内的抑制明细视图 */
export interface PerfWatchdogSuppressionView {
  /** 抑制发生时间戳 */
  at: number;
  /** 指标名 */
  metric: string;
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

/** 看门狗快照视图 */
export interface PerfWatchdogSnapshotView {
  /** 采样时间戳 */
  capturedAt: number;
  /** 告警冷却时长 */
  cooldownMs: number;
  /** 分位窗口容量 */
  windowCapacity?: number;
  /** 各指标总览 */
  metrics: Record<string, PerfWatchdogMetricView>;
  /** 各维度 */
  dimensions: Record<string, PerfWatchdogDimensionView>;
  /** 最近告警（有界） */
  recentAlerts: PerfWatchdogAlertView[];
  /** 最近冷却抑制明细（有界；旧快照可能缺省） */
  recentSuppressions?: PerfWatchdogSuppressionView[];
}

/** 快照 RPC 结果 */
export type PerfWatchdogSnapshotResult =
  | { status: 'ok'; snapshot: PerfWatchdogSnapshotView }
  | { status: 'error'; message: string };

/** 看门狗窗口内原始采样视图（按写入顺序） */
export interface PerfWatchdogRawSamplesView {
  /** 采样时间戳 */
  capturedAt: number;
  /** 各总览指标原始值 */
  metrics: Record<string, number[]>;
  /** 各维度键原始值 */
  dimensions: Record<string, number[]>;
}

/** 原始采样 RPC 结果 */
export type PerfWatchdogRawSamplesResult =
  | { status: 'ok'; samples: PerfWatchdogRawSamplesView }
  | { status: 'error'; message: string };
