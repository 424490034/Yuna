import type { Aria2TaskSpeedSample } from '../../../../../../../../../main/utils/aria2/types/monitor';

/** 活动图表范围键 */
export type ActivityRangeKey = 'recent' | 'medium' | 'all';

/** 活动图表范围选项 */
export interface ActivityRangeOption {
  /** 范围键 */
  key: ActivityRangeKey;
  /** 文案键 */
  labelKey: string;
  /** 采样点数量，0 表示不裁剪 */
  pointCount: number;
}

/** 图表坐标点 */
export interface ActivityChartPoint {
  /** 横坐标 */
  x: number;
  /** 纵坐标 */
  y: number;
}

/** 活动图表模型 */
export interface ActivityChartModel {
  /** 下载折线坐标串 */
  downPoints: string;
  /** 上传折线坐标串 */
  upPoints: string;
  /** 峰值下载速度 */
  peakDownloadSpeed: number;
  /** 峰值上传速度 */
  peakUploadSpeed: number;
  /** 当前下载速度 */
  currentDownloadSpeed: number;
  /** 当前上传速度 */
  currentUploadSpeed: number;
  /** 最新采样点 */
  latestPoint: ActivityChartPoint;
  /** 峰值采样点 */
  peakPoint: ActivityChartPoint;
}

/** 范围选项，监控默认约 2 秒一个采样点 */
export const ACTIVITY_RANGE_OPTIONS: ActivityRangeOption[] = [
  { key: 'recent', labelKey: 'Recent 1 min', pointCount: 30 },
  { key: 'medium', labelKey: 'Recent 2 min', pointCount: 60 },
  { key: 'all', labelKey: 'All samples', pointCount: 0 },
];

/**
 * 按范围裁剪采样
 * @param samples 原始采样
 * @param range 范围键
 * @returns 裁剪后的采样
 */
export const sliceActivitySamples = (
  samples: Aria2TaskSpeedSample[],
  range: ActivityRangeKey,
): Aria2TaskSpeedSample[] => {
  const option = ACTIVITY_RANGE_OPTIONS.find((item) => item.key === range);
  if (!option || option.pointCount <= 0 || samples.length <= option.pointCount) {
    return samples;
  }
  return samples.slice(-option.pointCount);
};

/**
 * 构建活动图表模型
 * @param samples 采样数据
 * @param width 逻辑宽度
 * @param height 逻辑高度
 * @param padding 上下留白
 * @returns 图表模型，无采样时返回 null
 */
export const buildActivityChart = (
  samples: Aria2TaskSpeedSample[],
  width = 1000,
  height = 300,
  padding = 10,
): ActivityChartModel | null => {
  if (samples.length === 0) {
    return null;
  }

  // 峰值速度集合，至少为 1 避免除零
  const peakDownloadSpeed = Math.max(
    0,
    ...samples.map((sample) => sample.downloadSpeed),
  );
  const peakUploadSpeed = Math.max(
    0,
    ...samples.map((sample) => sample.uploadSpeed),
  );
  const maxSpeed = Math.max(1, peakDownloadSpeed, peakUploadSpeed);
  const drawableHeight = Math.max(1, height - padding * 2);

  // 峰值点索引，取首个达到峰值的采样
  const peakIndex = samples.findIndex(
    (sample) =>
      Math.max(sample.downloadSpeed, sample.uploadSpeed) ===
      Math.max(peakDownloadSpeed, peakUploadSpeed),
  );
  const safePeakIndex = peakIndex >= 0 ? peakIndex : samples.length - 1;
  const latestIndex = samples.length - 1;

  /** 计算采样点坐标 */
  const toPoint = (index: number, speed: number): ActivityChartPoint => {
    const x =
      samples.length === 1 ? width / 2 : (index / (samples.length - 1)) * width;
    const y = height - padding - (speed / maxSpeed) * drawableHeight;
    return { x, y };
  };

  /** 生成折线坐标串 */
  const toPoints = (key: 'downloadSpeed' | 'uploadSpeed'): string =>
    samples
      .map((sample, index) => {
        const point = toPoint(index, sample[key]);
        return `${point.x.toFixed(1)},${point.y.toFixed(1)}`;
      })
      .join(' ');

  const latest = samples[latestIndex];

  return {
    downPoints: toPoints('downloadSpeed'),
    upPoints: toPoints('uploadSpeed'),
    peakDownloadSpeed,
    peakUploadSpeed,
    currentDownloadSpeed: latest?.downloadSpeed ?? 0,
    currentUploadSpeed: latest?.uploadSpeed ?? 0,
    latestPoint: toPoint(latestIndex, latest?.downloadSpeed ?? 0),
    peakPoint: toPoint(
      safePeakIndex,
      Math.max(
        samples[safePeakIndex]?.downloadSpeed ?? 0,
        samples[safePeakIndex]?.uploadSpeed ?? 0,
      ),
    ),
  };
};
