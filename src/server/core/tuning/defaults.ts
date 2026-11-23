import type {
  NumericTuningField,
  TuningFieldBounds,
  TuningSettings,
} from './types';

/** 1 MiB 字节数 */
export const MIB = 1024 * 1024;

/** 1 KiB 字节数 */
export const KIB = 1024;

/** 默认调优参数，使用 aria2 的默认值 */
export const DEFAULT_TUNING_SETTINGS: TuningSettings = {
  maxConcurrentDownloads: 5,
  split: 5,
  maxConnectionPerServer: 1,
  minSplitSize: 20 * MIB,
  diskCache: 16 * MIB,
  fileAllocation: 'prealloc',
  btMaxPeers: 55,
  btRequestPeerSpeedLimit: 50 * KIB,
  seedRatio: 1,
  seedTime: 0,
  maxOverallDownloadLimit: 0,
  maxOverallUploadLimit: 0,
};

/** 数值字段取值范围 */
export const TUNING_BOUNDS: Record<NumericTuningField, TuningFieldBounds> = {
  maxConcurrentDownloads: { min: 1, max: 128, integer: true },
  split: { min: 1, max: 64, integer: true },
  maxConnectionPerServer: { min: 1, max: 64, integer: true },
  minSplitSize: { min: MIB, max: 1024 * MIB, integer: true },
  diskCache: { min: 0, max: 1024 * MIB, integer: true },
  btMaxPeers: { min: 0, max: 2048, integer: true },
  btRequestPeerSpeedLimit: { min: 0, max: 100 * MIB, integer: true },
  seedRatio: { min: 0, max: 100, integer: false },
  seedTime: { min: 0, max: 525600, integer: true },
  maxOverallDownloadLimit: { min: 0, max: 1024 * MIB, integer: true },
  maxOverallUploadLimit: { min: 0, max: 1024 * MIB, integer: true },
};

/** 合法文件分配模式 */
export const FILE_ALLOCATION_MODES = new Set<string>([
  'none',
  'prealloc',
  'trunc',
  'falloc',
]);
