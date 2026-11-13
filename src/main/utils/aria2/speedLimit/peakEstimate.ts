import type { SpeedLimitHistoryPeak, SpeedLimitSettingsPatch } from './types';

/** 默认带宽预留百分比 */
const DEFAULT_HEADROOM_PERCENT = 80;

/**
 * 根据历史峰值构建自适应补丁
 * @param peak 历史峰值
 * @param headroomPercent 可用带宽百分比
 * @returns 限速补丁
 */
export const buildPeakEstimatePatch = (
  peak: SpeedLimitHistoryPeak,
  headroomPercent = DEFAULT_HEADROOM_PERCENT,
): SpeedLimitSettingsPatch => {
  const safeHeadroom = Math.min(
    100,
    Math.max(1, Math.floor(headroomPercent) || DEFAULT_HEADROOM_PERCENT),
  );
  return {
    auto: {
      adaptive: {
        linkDown: Math.max(0, Math.floor(peak.download)),
        linkUp: Math.max(0, Math.floor(peak.upload)),
        headroomPercent: safeHeadroom,
      },
    },
  };
};

/**
 * 从速度采样计算历史峰值
 * @param samples 采样
 * @returns 历史峰值
 */
export const computePeakFromSamples = (
  samples: Array<{ downloadSpeed: number; uploadSpeed: number }>,
): SpeedLimitHistoryPeak => {
  let download = 0;
  let upload = 0;
  samples.forEach((sample) => {
    download = Math.max(download, Math.max(0, sample.downloadSpeed));
    upload = Math.max(upload, Math.max(0, sample.uploadSpeed));
  });
  return { download, upload, sampleCount: samples.length };
};
