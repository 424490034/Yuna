import type { GlobalStats } from '../core/types';

/** MDXP 标准统计字段，保留旧的元数据字段以兼容历史客户端 */
export type MdxpStats = GlobalStats & {
  /** 标准下载速度别名 */
  totalDownloadSpeed: number;
  /** 标准上传速度别名 */
  totalUploadSpeed: number;
  /** 标准活动任务数别名 */
  activeTasks: number;
  /** 标准等待任务数别名 */
  waitingTasks: number;
  /** 标准已停止任务数别名 */
  stoppedTasks: number;
};

/**
 * 将核心统计映射为 MDXP 标准字段
 * @param stats 核心统计
 * @returns 同时包含标准字段与旧字段的统计
 */
export const toMdxpStats = (stats: GlobalStats): MdxpStats => {
  return {
    ...stats,
    totalDownloadSpeed: stats.downloadSpeed,
    totalUploadSpeed: stats.uploadSpeed,
    activeTasks: stats.numActive,
    waitingTasks: stats.numWaiting,
    stoppedTasks: stats.numStopped,
  };
};
