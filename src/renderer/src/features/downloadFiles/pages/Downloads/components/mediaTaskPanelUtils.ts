import type { MediaDownloadTask } from '../../../../../apis/aria2/media';

/** 状态文案 */
export const MEDIA_STATUS_LABELS: Record<MediaDownloadTask['status'], string> =
  {
    queued: 'Queued',
    downloading: 'Downloading',
    paused: 'Paused',
    completed: 'Completed',
    failed: 'Failed',
    cancelled: 'Cancelled',
  };

/**
 * 格式化已处理时长
 * @param milliseconds 毫秒
 * @returns 文本
 */
export const formatMediaDuration = (milliseconds: number): string => {
  const totalSeconds = Math.max(0, Math.floor(milliseconds / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const pad = (value: number): string => String(value).padStart(2, '0');
  return hours > 0
    ? `${hours}:${pad(minutes)}:${pad(seconds)}`
    : `${pad(minutes)}:${pad(seconds)}`;
};

/**
 * 读取状态色调
 * @param status 状态
 * @returns 颜色
 */
export const mediaStatusTone = (
  status: MediaDownloadTask['status'],
): string => {
  if (status === 'completed') {
    return 'var(--dl-chart-1)';
  }
  if (status === 'failed') {
    return 'var(--dl-destructive)';
  }
  if (status === 'cancelled') {
    return 'var(--dl-muted-foreground)';
  }
  return 'var(--dl-foreground)';
};
