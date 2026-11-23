import { MIB, TUNING_BOUNDS } from './defaults';
import type {
  TuningRecommendation,
  TuningRecommendationInput,
} from './types';

/** 单个任务建议缓存下限（字节） */
const CACHE_PER_ACTIVE_TASK = 16 * MIB;

/** 建议缓存上限（字节） */
const CACHE_RECOMMEND_MAX = 512 * MIB;

/** 有限任务建议每节点数下限 */
const BT_PEERS_PER_ACTIVE_TASK = 30;

/** BT 节点建议上限 */
const BT_PEERS_RECOMMEND_MAX = 200;

/** 1 GiB 字节数 */
const GIB = 1024 * MIB;

/** 低空间判定阈值（可用比例） */
const LOW_SPACE_RATIO = 0.05;

/** 低空间判定阈值（可用字节） */
const LOW_SPACE_BYTES = 2 * GIB;

/** 空间充足判定阈值（可用字节） */
const AMPLE_SPACE_BYTES = 50 * GIB;

/** 空间充足判定阈值（可用比例） */
const AMPLE_SPACE_RATIO = 0.2;

/**
 * 格式化空间描述
 * @param freeBytes 可用字节
 * @param freeRatio 可用比例
 * @returns 展示文本
 */
const formatSpace = (freeBytes: number, freeRatio: number): string =>
  `约 ${(freeBytes / GIB).toFixed(1)} GiB（${Math.round(freeRatio * 100)}%）`;

/**
 * 将数值限制在范围内
 * @param value 原始值
 * @param min 最小值
 * @param max 最大值
 * @returns 限制后的值
 */
const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

/**
 * 根据引擎统计与当前设置生成调优建议
 * @param input 当前设置与统计
 * @returns 确定性建议列表
 */
export const buildTuningRecommendations = (
  input: TuningRecommendationInput,
): TuningRecommendation[] => {
  const { tuning, stats, disk } = input;
  const recommendations: TuningRecommendation[] = [];

  if (disk) {
    const lowSpace =
      disk.freeRatio < LOW_SPACE_RATIO || disk.freeBytes < LOW_SPACE_BYTES;
    if (lowSpace && tuning.fileAllocation !== 'none') {
      recommendations.push({
        field: 'fileAllocation',
        currentValue: tuning.fileAllocation,
        recommendedValue: 'none',
        reason:
          `磁盘剩余空间${formatSpace(disk.freeBytes, disk.freeRatio)}，` +
          '空间紧张，建议关闭文件预分配以避免预留空间导致写入失败。',
      });
    } else if (
      disk.freeBytes >= AMPLE_SPACE_BYTES &&
      disk.freeRatio >= AMPLE_SPACE_RATIO &&
      tuning.fileAllocation === 'none'
    ) {
      recommendations.push({
        field: 'fileAllocation',
        currentValue: tuning.fileAllocation,
        recommendedValue: 'prealloc',
        reason:
          `磁盘剩余空间${formatSpace(disk.freeBytes, disk.freeRatio)}，` +
          '空间充足，建议启用文件预分配以减少碎片。',
      });
    }
  }

  if (
    stats &&
    stats.numWaiting > 0 &&
    stats.numActive >= tuning.maxConcurrentDownloads
  ) {
    const desired = clamp(
      stats.numActive + stats.numWaiting,
      TUNING_BOUNDS.maxConcurrentDownloads.min,
      TUNING_BOUNDS.maxConcurrentDownloads.max,
    );
    if (desired > tuning.maxConcurrentDownloads) {
      recommendations.push({
        field: 'maxConcurrentDownloads',
        currentValue: tuning.maxConcurrentDownloads,
        recommendedValue: desired,
        reason:
          `当前 ${stats.numActive} 个活动任务、${stats.numWaiting} 个等待任务，` +
          `并发上限 ${tuning.maxConcurrentDownloads} 导致排队，建议提升到 ${desired}。`,
      });
    }
  }

  if (tuning.split > tuning.maxConnectionPerServer) {
    const desired = clamp(
      tuning.split,
      TUNING_BOUNDS.maxConnectionPerServer.min,
      TUNING_BOUNDS.maxConnectionPerServer.max,
    );
    if (desired > tuning.maxConnectionPerServer) {
      recommendations.push({
        field: 'maxConnectionPerServer',
        currentValue: tuning.maxConnectionPerServer,
        recommendedValue: desired,
        reason:
          `单任务分段数 ${tuning.split} 大于每服务器连接上限 ` +
          `${tuning.maxConnectionPerServer}，连接会被截断，建议提高上限到 ${desired}。`,
      });
    }
  }

  if (stats && stats.numActive > 0) {
    const desired = clamp(
      stats.numActive * CACHE_PER_ACTIVE_TASK,
      CACHE_PER_ACTIVE_TASK,
      CACHE_RECOMMEND_MAX,
    );
    if (tuning.diskCache < desired) {
      recommendations.push({
        field: 'diskCache',
        currentValue: tuning.diskCache,
        recommendedValue: desired,
        reason:
          `当前 ${stats.numActive} 个活动任务，建议磁盘缓存不低于 ` +
          `${Math.round(desired / MIB)} MiB 以减少磁盘随机读写。`,
      });
    }
  }

  if (
    stats &&
    stats.numActive > 0 &&
    tuning.btMaxPeers > 0 &&
    tuning.btMaxPeers < stats.numActive * BT_PEERS_PER_ACTIVE_TASK
  ) {
    const desired = clamp(
      stats.numActive * BT_PEERS_PER_ACTIVE_TASK,
      TUNING_BOUNDS.btMaxPeers.min,
      Math.min(
        BT_PEERS_RECOMMEND_MAX,
        TUNING_BOUNDS.btMaxPeers.max,
      ),
    );
    if (desired > tuning.btMaxPeers) {
      recommendations.push({
        field: 'btMaxPeers',
        currentValue: tuning.btMaxPeers,
        recommendedValue: desired,
        reason:
          `当前 ${stats.numActive} 个活动任务，BT 节点上限 ` +
          `${tuning.btMaxPeers} 可能限制来源数量，建议提升到 ${desired}。`,
      });
    }
  }

  if (tuning.seedRatio === 0 && tuning.seedTime === 0) {
    recommendations.push({
      field: 'seedRatio',
      currentValue: tuning.seedRatio,
      recommendedValue: 1,
      reason:
        '当前未设置做种比例与做种时长，任务会持续做种占用上传带宽，' +
        '建议设置做种比例为 1.0。',
    });
  }

  return recommendations;
};
