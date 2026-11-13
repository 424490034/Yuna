import type { Aria2TaskSpeedSample } from '../types/monitor';

/** 默认单任务采样上限 */
export const TASK_SAMPLE_LIMIT = 180;

/** 单任务采样数据库保留条数 */
export const TASK_SAMPLE_RETENTION_LIMIT = 3600;

/**
 * 追加单任务速度采样
 * 超过上限时丢弃最早的数据，保证内存占用稳定
 * @param samples 现有采样
 * @param sample 新采样
 * @param limit 采样上限
 * @returns 新的采样列表
 */
export const appendTaskSample = (
  samples: Aria2TaskSpeedSample[],
  sample: Aria2TaskSpeedSample,
  limit = TASK_SAMPLE_LIMIT,
): Aria2TaskSpeedSample[] => {
  const safeLimit = Math.max(1, Math.floor(limit));
  return [...samples, sample].slice(-safeLimit);
};
