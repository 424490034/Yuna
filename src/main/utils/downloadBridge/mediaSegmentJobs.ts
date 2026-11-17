import path from 'node:path';
import type { MediaSegmentPlan, MediaTrackPlan } from '../mediaDownload/types';
import type {
  SegmentDownloadProgress,
  SegmentDownloadResult,
} from './mediaSegmentDispatcherTypes';

/** 下载任务 */
export interface SegmentJob {
  /** 顺序索引 */
  index: number;
  /** 分片类型 */
  kind: 'init' | 'segment';
  /** 分片信息 */
  part: MediaSegmentPlan;
  /** 输出路径 */
  outPath: string;
  /** 剩余重试次数 */
  retriesLeft: number;
  /** 已知大小 */
  knownSize: number;
}

/** 活动任务字节快照 */
export interface SegmentSeenBytes {
  /** 已完成字节 */
  completed: number;
  /** 总字节 */
  total: number;
}

/**
 * 构造分片文件名
 * @param index 索引
 * @param extension 扩展名
 * @returns 文件名
 */
const buildPartName = (index: number, extension: string): string =>
  `${String(index).padStart(6, '0')}${extension}`;

/**
 * 构造轨道任务列表
 * @param track 轨道计划
 * @param dir 输出目录
 * @param extension 分片扩展名
 * @param retries 重试次数
 * @returns 任务列表
 */
export const buildSegmentJobs = (
  track: MediaTrackPlan,
  dir: string,
  extension: string,
  retries: number,
): SegmentJob[] => {
  const parts: Array<{ kind: 'init' | 'segment'; part: MediaSegmentPlan }> = [];
  if (track.init) {
    parts.push({ kind: 'init', part: track.init });
  }
  track.segments.forEach((segment) => {
    parts.push({ kind: 'segment', part: segment });
  });
  return parts.map((item, index) => ({
    ...item,
    index,
    outPath: path.join(
      dir,
      buildPartName(index, item.kind === 'init' ? '.mp4' : extension),
    ),
    retriesLeft: retries,
    knownSize: item.part.range?.length ?? 0,
  }));
};

/**
 * 构造下载结果
 * @param jobs 任务列表
 * @returns 下载结果
 */
export const buildSegmentResult = (
  jobs: SegmentJob[],
): SegmentDownloadResult => {
  const sorted = [...jobs].sort((left, right) => left.index - right.index);
  const initJob = sorted.find((job) => job.kind === 'init');
  return {
    ...(initJob ? { initPath: initJob.outPath } : {}),
    partPaths: sorted
      .filter((job) => job.kind === 'segment')
      .map((job) => job.outPath),
  };
};

/**
 * 计算下载进度
 * @param jobs 任务列表
 * @param seen 活动任务字节
 * @param completedJobs 已完成任务数
 * @param completedBytes 已完成字节
 * @returns 进度
 */
export const computeSegmentProgress = (
  jobs: SegmentJob[],
  seen: Map<string, SegmentSeenBytes>,
  completedJobs: number,
  completedBytes: number,
): SegmentDownloadProgress => {
  const total = jobs.length;
  let partial = 0;
  let activeBytes = 0;
  for (const snapshot of seen.values()) {
    activeBytes += snapshot.completed;
    if (snapshot.total > 0) {
      partial += Math.min(1, snapshot.completed / snapshot.total);
    }
  }
  const knownBytes = jobs.reduce((sum, job) => sum + job.knownSize, 0);
  const allKnown = jobs.every((job) => job.knownSize > 0);
  return {
    fraction:
      total > 0 ? Math.min(1, (completedJobs + partial) / total) : 0,
    completedParts: completedJobs,
    totalParts: total,
    downloadedBytes: completedBytes + activeBytes,
    totalBytes: allKnown ? knownBytes : 0,
  };
};
