import type { TuningSettings } from './types';

/** 全局即时限速选项键 */
const DOWNLOAD_LIMIT_KEY = 'max-overall-download-limit';
/** 上传即时限速选项键 */
const UPLOAD_LIMIT_KEY = 'max-overall-upload-limit';

/**
 * 将调优设置映射为 aria2 全局选项
 * @param tuning 调优设置
 * @returns aria2 changeGlobalOption 选项
 */
export const buildTuningOptions = (
  tuning: TuningSettings,
): Record<string, string> => {
  return {
    'max-concurrent-downloads': String(tuning.maxConcurrentDownloads),
    split: String(tuning.split),
    'max-connection-per-server': String(tuning.maxConnectionPerServer),
    'min-split-size': String(tuning.minSplitSize),
    'disk-cache': String(tuning.diskCache),
    'file-allocation': tuning.fileAllocation,
    'bt-max-peers': String(tuning.btMaxPeers),
    'bt-request-peer-speed-limit': String(
      tuning.btRequestPeerSpeedLimit,
    ),
    'seed-ratio': String(tuning.seedRatio),
    'seed-time': String(tuning.seedTime),
    [DOWNLOAD_LIMIT_KEY]: String(tuning.maxOverallDownloadLimit),
    [UPLOAD_LIMIT_KEY]: String(tuning.maxOverallUploadLimit),
  };
};

/**
 * 在限速未生效方向补入调优基线，避免 0 限速覆盖基线
 * @param options 即时限速选项
 * @param tuning 调优设置
 * @returns 合并后的全局选项
 */
export const mergeTuningBaseline = (
  options: Record<string, string>,
  tuning: TuningSettings,
): Record<string, string> => {
  const merged = { ...options };
  if (
    merged[DOWNLOAD_LIMIT_KEY] === '0' &&
    tuning.maxOverallDownloadLimit > 0
  ) {
    merged[DOWNLOAD_LIMIT_KEY] = String(tuning.maxOverallDownloadLimit);
  }
  if (
    merged[UPLOAD_LIMIT_KEY] === '0' &&
    tuning.maxOverallUploadLimit > 0
  ) {
    merged[UPLOAD_LIMIT_KEY] = String(tuning.maxOverallUploadLimit);
  }
  return merged;
};
