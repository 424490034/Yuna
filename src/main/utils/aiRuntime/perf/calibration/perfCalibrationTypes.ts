/**
 * perfCalibrationTypes — 分维压测探针与运行期的共享类型。
 */

import type { PerfSampleDimensions } from '../perfDimensions';
import type { PerfMetricName } from '../perfWatchdogCore';

/** 单探针采样结果 */
export interface CalibrationProbeResult {
  /** 探针标识 */
  probe: string;
  /** 指标名 */
  metric: PerfMetricName;
  /** 维度标签 */
  labels: PerfSampleDimensions;
  /** 有界维度键 */
  dimensionKey: string;
  /** 逐次耗时样本（毫秒） */
  samples: number[];
  /** 探针说明（可选） */
  note?: string;
}

/** 负载档位 */
export type CalibrationProfile = 'small' | 'full';

/** 运行参数 */
export interface CalibrationOptions {
  /** 负载档位 */
  profile: CalibrationProfile;
  /** 预热样本数 */
  warmup: number;
  /** 尾部裁剪比例 */
  trimTopRatio: number;
  /** 噪声带宽比例 */
  noiseBandRatio: number;
  /** 上调推荐安全系数 */
  raiseSafetyFactor: number;
}
