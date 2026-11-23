import type { TaskStatus } from '../../../../../../../apis/aria2/query';
import type { DownloadTaskView } from '../../../types';

/** 生命周期传输指标 */
export interface LifecycleMetrics {
  /** 累计下载字节数，无数据为 null */
  downloadedBytes: number | null;
  /** 累计上传字节数，无数据为 null */
  uploadedBytes: number | null;
  /** 活动时长（秒），无有效起止时间为 null */
  activeSeconds: number | null;
  /** 是否存在任意传输数据 */
  hasTransferData: boolean;
}

/**
 * 解析状态字节字段
 * @param value 字符串字节数
 * @returns 合法字节数或 null
 */
export const parseStatusBytes = (value?: string): number | null => {
  if (value === undefined || value === null || value.trim() === '') {
    return null;
  }
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return null;
  }
  return parsed;
};

/**
 * 构建生命周期传输指标
 * 优先使用任务状态字节数，缺失时回退任务视图中的下载量
 * @param task 任务视图
 * @param status 任务状态
 * @param now 当前时间戳
 * @returns 生命周期指标
 */
export const buildLifecycleMetrics = (
  task: DownloadTaskView,
  status: TaskStatus | undefined,
  now = Date.now(),
): LifecycleMetrics => {
  const statusDownloaded = parseStatusBytes(status?.completedLength);
  const statusUploaded = parseStatusBytes(status?.uploadLength);
  const hasTaskDownload = task.totalBytes > 0 || task.completedBytes > 0;
  const downloadedBytes =
    statusDownloaded ?? (hasTaskDownload ? task.completedBytes : null);

  // 活动时长：已存在完成时间时以完成时间为终点，否则计算到当前时间
  const startAt = task.createdAt > 0 ? task.createdAt : null;
  const endAt = task.finishedAt > 0 ? task.finishedAt : now;
  const activeSeconds =
    startAt !== null && endAt >= startAt
      ? Math.max(0, (endAt - startAt) / 1000)
      : null;

  return {
    downloadedBytes,
    uploadedBytes: statusUploaded,
    activeSeconds,
    hasTransferData: downloadedBytes !== null || statusUploaded !== null,
  };
};
