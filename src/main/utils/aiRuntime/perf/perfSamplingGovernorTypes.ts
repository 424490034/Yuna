/**
 * perfSamplingGovernorTypes — 运行时采样节流的配置、决策与统计类型。
 *
 * 口径：
 * - 降频倍率、窗口、失败阈值与新鲜度全部有界，非法值回退到安全默认；
 * - 统计字段只增不减，降频与丢弃状态对诊断调用方始终可见；
 * - 决策类型显式区分采样、跳过与过期丢弃，丢弃绝不写入指标窗口。
 */

/** 采样状态：常频或降频 */
export type PerfSamplingState = 'normal' | 'downgraded';

/** 单次 tick 的采样决策 */
export type PerfSamplingDecisionKind = 'sample' | 'skip' | 'discard';

/** 默认降频倍率 */
export const DEFAULT_PERF_DOWNGRADE_FACTOR = 4;

/** 默认降频窗口（5 分钟） */
export const DEFAULT_PERF_DOWNGRADE_WINDOW_MS = 5 * 60 * 1000;

/** 默认连续失败阈值 */
export const DEFAULT_PERF_DOWNGRADE_FAILURE_THRESHOLD = 2;

/** 降频倍率上限（保证有界） */
export const MAX_PERF_DOWNGRADE_FACTOR = 12;

/** 最小降频窗口 */
export const MIN_PERF_DOWNGRADE_WINDOW_MS = 1_000;

/** 最大降频窗口（1 小时） */
export const MAX_PERF_DOWNGRADE_WINDOW_MS = 60 * 60 * 1000;

/** 最大连续失败阈值 */
export const MAX_PERF_DOWNGRADE_FAILURE_THRESHOLD = 10;

/** 采样间隔上限（1 小时） */
export const MAX_PERF_SAMPLING_INTERVAL_MS = 60 * 60 * 1000;

/** 过期判定上限（1 小时） */
export const MAX_PERF_SAMPLE_FRESHNESS_MS = 60 * 60 * 1000;

/** 可配置的采样节流参数 */
export interface PerfSamplingConfig {
  /** 降频倍率（默认 4，钳制 1~12） */
  downgradeFactor?: number;
  /** 降频窗口时长（默认 5 分钟，钳制 1 秒~1 小时） */
  downgradeWindowMs?: number;
  /** 触发降频的连续失败次数（默认 2，钳制 1~10） */
  failureThreshold?: number;
  /** 采样新鲜度上限，超过视为过期（默认 3 倍间隔，钳制 0~1 小时） */
  freshnessMs?: number;
  /** 降频有效间隔上限（默认 1 小时，且不小于常频间隔） */
  maxIntervalMs?: number;
}

/** 采样节流构造参数 */
export interface PerfSamplingGovernorOptions extends PerfSamplingConfig {
  /** 常频采样间隔 */
  sampleIntervalMs: number;
}

/** 单次采样决策 */
export interface PerfSamplingDecision {
  /** 决策类型：采样 / 跳过 / 过期丢弃 */
  kind: PerfSamplingDecisionKind;
  /** 决策时的采样状态 */
  state: PerfSamplingState;
  /** 是否为过期采样 */
  stale: boolean;
  /** 下一次采样时间戳（常频无固定值时为空） */
  nextSampleAt: number | null;
}

/** 采样统计快照 */
export interface PerfSamplingStats {
  /** 当前采样状态 */
  state: PerfSamplingState;
  /** 常频采样间隔 */
  sampleIntervalMs: number;
  /** 降频有效间隔 */
  effectiveIntervalMs: number;
  /** 降频窗口结束时间戳 */
  downgradeUntil: number | null;
  /** 新鲜度上限 */
  freshnessMs: number;
  /** 已处理的 tick 总数 */
  ticks: number;
  /** 已尝试采样次数 */
  sampled: number;
  /** 降频跳过的 tick 数 */
  skipped: number;
  /** 过期丢弃的采样数 */
  discarded: number;
  /** 采样异常次数 */
  failures: number;
  /** 连续采样异常次数 */
  consecutiveFailures: number;
  /** 进入降频次数 */
  downgrades: number;
  /** 恢复常频次数 */
  recoveries: number;
  /** 最近一次采样时间戳 */
  lastSampleAt: number | null;
  /** 最近一次过期丢弃时间戳 */
  lastDiscardedAt: number | null;
  /** 最近一次采样异常时间戳 */
  lastFailureAt: number | null;
  /** 最近一次采样异常信息 */
  lastFailureMessage: string | null;
  /** 采样质量是否降级（降频中、存在未恢复异常或丢弃后未重采） */
  degraded: boolean;
}
