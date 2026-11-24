/**
 * perfCalibrationCore — P95 分维压测的纯计算与阈值建议。
 *
 * 口径：
 * - 样本先清洗（丢弃非有限值与负值），再按 warmup 与可选尾部裁剪去除启动与抖动噪声；
 * - 分位复用有界窗口的 nearest-rank 口径，保证与线上看门狗判定一致；
 * - 决策只输出建议，不修改线上阈值；未达到最小样本数时明确标记样本不足；
 * - 噪声带宽内的超出视为抖动，不触发上调建议，避免单次抖动放大阈值；
 * - 下载与批量 Git 属于外部 IO 噪声维度，默认不纳入校准。
 */

import { computePercentile } from '../perfPercentileWindow';
import type { PerfMetricName, PerfThresholdMode } from '../perfWatchdogCore';

/** 分位统计结果 */
export interface CalibrationStats {
  /** 有效样本数 */
  count: number;
  /** 最小值 */
  min: number;
  /** 最大值 */
  max: number;
  /** 中位数 */
  p50: number;
  /** P95 */
  p95: number;
  /** P99 */
  p99: number;
  /** 均值 */
  mean: number;
}

/** 样本预处理选项 */
export interface CalibrationSampleOptions {
  /** 丢弃的前若干条预热样本数 */
  warmup: number;
  /** 从尾部裁剪的极端噪声比例（0~0.5） */
  trimTopRatio: number;
}

/** 阈值评估输入 */
export interface CalibrationThresholdInput {
  /** 线上阈值上限 */
  limit: number;
  /** 判定方式 */
  mode: PerfThresholdMode;
  /** 触发决策的最小样本数 */
  minSamples: number;
  /** 噪声带宽比例（相对阈值） */
  noiseBandRatio: number;
  /** 上调推荐时的安全系数 */
  raiseSafetyFactor: number;
}

/** 决策状态 */
export type CalibrationStatus = 'keep' | 'raise' | 'insufficient';

/** 单探针阈值决策 */
export interface CalibrationDecision {
  /** 探针标识（如 index.sync.small） */
  probe: string;
  /** 指标名 */
  metric: PerfMetricName;
  /** 有界维度键 */
  dimensionKey: string;
  /** 判定方式 */
  mode: PerfThresholdMode;
  /** 样本统计 */
  stats: CalibrationStats;
  /** 实际参与判定的观测值 */
  observed: number;
  /** 线上阈值 */
  limit: number;
  /** 观测值相对阈值比例 */
  ratio: number;
  /** 距离阈值的剩余比例（负值表示已超出） */
  headroomRatio: number;
  /** 决策状态 */
  status: CalibrationStatus;
  /** 建议阈值（keep 时等于线上阈值，不会下调） */
  recommendedLimit: number;
  /** 人类可读原因 */
  reason: string;
}

/** 全空统计结果 */
const EMPTY_STATS: CalibrationStats = {
  count: 0,
  min: 0,
  max: 0,
  p50: 0,
  p95: 0,
  p99: 0,
  mean: 0,
};

/** 归一化比例到 0~1 */
function clampRatio(value: number, fallback: number): number {
  if (!Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(1, Math.max(0, value));
}

/**
 * 清洗样本：只保留有限且非负的耗时。
 * @param samples 原始样本
 * @returns 清洗后的样本
 */
export function sanitizeCalibrationSamples(samples: readonly number[]): number[] {
  return samples.filter((value) => Number.isFinite(value) && value >= 0);
}

/**
 * 预处理样本：清洗后丢弃预热样本并裁剪尾部极端噪声。
 * @param samples 原始样本
 * @param options 预处理选项
 * @returns 预处理后的样本（可能为空）
 */
export function prepareCalibrationSamples(
  samples: readonly number[],
  options: CalibrationSampleOptions,
): number[] {
  const cleaned = sanitizeCalibrationSamples(samples);
  const warmup = Math.max(0, Math.floor(options.warmup));
  const kept = cleaned.slice(Math.min(warmup, cleaned.length));
  if (kept.length <= 1) {
    return kept;
  }
  const ratio = clampRatio(options.trimTopRatio, 0);
  const trim = Math.floor(kept.length * ratio);
  if (trim <= 0) {
    return kept;
  }
  const remain = Math.max(1, kept.length - trim);
  return kept.slice(0, remain);
}

/**
 * 计算分位统计；空样本返回全零。
 * @param samples 已预处理样本
 * @returns 分位统计
 */
export function computeCalibrationStats(samples: readonly number[]): CalibrationStats {
  if (samples.length === 0) {
    return { ...EMPTY_STATS };
  }
  const total = samples.reduce((sum, value) => sum + value, 0);
  return {
    count: samples.length,
    min: computePercentile(samples, 0),
    max: computePercentile(samples, 1),
    p50: computePercentile(samples, 0.5),
    p95: computePercentile(samples, 0.95),
    p99: computePercentile(samples, 0.99),
    mean: total / samples.length,
  };
}

/**
 * 将建议阈值向上取整到易读刻度，且不小于当前阈值。
 * @param value 原始建议值
 * @returns 取整后的建议阈值
 */
export function roundUpCalibrationLimit(value: number): number {
  const finite = Number.isFinite(value) && value > 0 ? value : 1;
  const step = finite >= 1_000 ? 100 : finite >= 100 ? 10 : 1;
  return Math.ceil(finite / step) * step;
}

/**
 * 依据统计结果与线上阈值给出决策；不会下调线上阈值。
 * @param input 评估输入
 * @returns 阈值决策
 */
export function evaluateCalibration(input: {
  probe: string;
  metric: PerfMetricName;
  dimensionKey: string;
  stats: CalibrationStats;
  threshold: CalibrationThresholdInput;
}): CalibrationDecision {
  const { probe, metric, dimensionKey, stats, threshold } = input;
  const minSamples = Math.max(1, Math.floor(threshold.minSamples));
  const observed = threshold.mode === 'p95' ? stats.p95 : stats.max;
  const ratio = threshold.limit > 0 ? observed / threshold.limit : 0;
  const headroomRatio = threshold.limit > 0 ? (threshold.limit - observed) / threshold.limit : 0;
  const base = {
    probe,
    metric,
    dimensionKey,
    mode: threshold.mode,
    stats,
    observed,
    limit: threshold.limit,
    ratio,
    headroomRatio,
    recommendedLimit: threshold.limit,
  };
  if (stats.count < minSamples) {
    return {
      ...base,
      status: 'insufficient',
      reason: `样本 ${stats.count} < 最小 ${minSamples}，不足以判定`,
    };
  }
  const band = Math.max(0, threshold.noiseBandRatio) * threshold.limit;
  if (observed <= threshold.limit) {
    return {
      ...base,
      status: 'keep',
      reason: `观测 ${observed.toFixed(2)}ms 未超阈值 ${threshold.limit}ms，余量 ${(headroomRatio * 100).toFixed(1)}%`,
    };
  }
  if (observed <= threshold.limit + band) {
    return {
      ...base,
      status: 'keep',
      reason: `观测 ${observed.toFixed(2)}ms 在噪声带宽 ${band.toFixed(2)}ms 内，保持阈值`,
    };
  }
  const safety = Math.max(1, threshold.raiseSafetyFactor);
  const recommendedLimit = Math.max(
    threshold.limit,
    roundUpCalibrationLimit(observed * safety),
  );
  return {
    ...base,
    status: 'raise',
    recommendedLimit,
    reason: `观测 ${observed.toFixed(2)}ms 超出阈值 ${threshold.limit}ms 且越过噪声带宽，建议上调至 ${recommendedLimit}ms`,
  };
}


