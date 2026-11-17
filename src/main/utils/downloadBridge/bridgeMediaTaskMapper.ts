import path from 'node:path';
import type {
  MediaDownloadStatus,
  MediaDownloadTask,
} from './mediaDownloadTypes';
import type { BridgeTaskDetail, BridgeTaskStatus } from './types';

/** Convert unknown to finite non-negative number */
const toNumber = (value: unknown): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
};

/** 媒体速率单位换算 */
const SPEED_UNITS: Record<string, number> = {
  B: 1,
  KB: 1024,
  MB: 1024 * 1024,
  GB: 1024 * 1024 * 1024,
};

/**
 * 解析媒体速率文本
 * @param value 速率文本
 * @returns 每秒字节数
 */
const parseMediaSpeed = (value: string): number => {
  const match = /([\d.]+)\s*(B|KB|MB|GB)\/s/i.exec(value);
  if (!match) {
    return 0;
  }
  const amount = Number(match[1]);
  const factor = SPEED_UNITS[match[2].toUpperCase()] ?? 0;
  return Number.isFinite(amount) && amount > 0
    ? Math.round(amount * factor)
    : 0;
};

/**
 * 转换媒体任务状态
 * @param status 媒体状态
 * @returns 桥接状态
 */
const normalizeMediaStatus = (
  status: MediaDownloadStatus,
): BridgeTaskStatus => {
  switch (status) {
    case 'queued':
      return 'queued';
    case 'downloading':
      return 'downloading';
    case 'paused':
      return 'paused';
    case 'completed':
      return 'completed';
    case 'failed':
      return 'failed';
    case 'cancelled':
      return 'removed';
    default:
      return 'failed';
  }
};

/**
 * 转换媒体任务为扩展摘要
 * @param task 媒体任务
 * @returns 扩展摘要
 */
export const toMediaDetail = (task: MediaDownloadTask): BridgeTaskDetail => {
  const percent = task.progressPercent;
  const status = normalizeMediaStatus(task.status);
  const progress =
    task.status === 'completed'
      ? 1
      : typeof percent === 'number' && Number.isFinite(percent)
        ? Math.min(1, Math.max(0, percent / 100))
        : 0;
  const speedBps = parseMediaSpeed(task.speed);
  const bytesDone = toNumber(task.downloadedBytes);
  return {
    id: task.id,
    type: task.kind === 'dash' ? 'dash' : 'hls',
    name: task.filename || task.id,
    status,
    bytesDone,
    bytesTotal: 0,
    speedBps,
    progress,
    dir: path.dirname(task.outputPath),
    error: task.status === 'failed' && task.error ? task.error : null,
    errorCode: null,
    etaSec: null,
    createdAt: toNumber(task.createdAt),
    finishedAt: toNumber(task.finishedAt),
    finalPath: task.status === 'completed' ? task.outputPath || null : null,
    infoHash: null,
  };
};
