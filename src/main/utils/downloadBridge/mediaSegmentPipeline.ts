import path from 'node:path';
import { assembleSegments } from '../mediaDownload/segmentAssembler';
import type { SegmentDecryptor } from '../mediaDownload/segmentDecryptor';
import type {
  MediaDownloadPlan,
  MediaTrackPlan,
} from '../mediaDownload/types';
import { decryptTrack } from './mediaSegmentDecrypt';
import { ensureSegmentDir, SegmentDownloader } from './mediaSegmentDownloader';
import type { SegmentDownloadProgress } from './mediaSegmentDownloader';
import type {
  MediaSegmentEngine,
  SegmentPollScheduler,
} from './mediaSegmentEngine';

/** 分段流水线结果 */
export interface SegmentPipelineResult {
  /** 组装后的视频文件 */
  videoPath: string;
  /** 组装后的音频文件 */
  audioPath?: string;
}

/** 分段流水线参数 */
export interface SegmentPipelineOptions {
  /** 下载计划 */
  plan: MediaDownloadPlan;
  /** 分片引擎 */
  engine: MediaSegmentEngine;
  /** 临时目录 */
  tempDir: string;
  /** 附加请求头 */
  headers: Record<string, string>;
  /** 并发上限 */
  concurrency: number;
  /** 重试次数 */
  retries: number;
  /** 轮询调度器 */
  pollScheduler: SegmentPollScheduler;
  /** 解密器 */
  decryptor: SegmentDecryptor;
  /** 下载器注册回调 */
  onDownloaders: (downloaders: SegmentDownloader[]) => void;
  /** 进度回调 */
  onProgress: (progress: SegmentDownloadProgress) => void;
  /** 任务是否仍然有效 */
  isActive: () => boolean;
}

/** 单轨道运行状态 */
interface TrackState {
  /** 轨道计划 */
  track: MediaTrackPlan;
  /** 输出目录 */
  dir: string;
  /** 进度 */
  progress: SegmentDownloadProgress;
  /** 下载结果路径 */
  download?: { initPath?: string; partPaths: string[] };
  /** 组装输出路径 */
  assembled?: string;
}

/**
 * 判断轨道所在流分组
 * @param track 轨道
 * @returns 视频或音频
 */
const trackStream = (track: MediaTrackPlan): 'video' | 'audio' =>
  track.role === 'audio' ? 'audio' : 'video';

/**
 * 合并多轨道进度
 * @param states 轨道状态
 * @returns 合并进度
 */
const mergeProgress = (states: TrackState[]): SegmentDownloadProgress => {
  let totalParts = 0;
  let completedParts = 0;
  let downloadedBytes = 0;
  let totalBytes = 0;
  let allBytesKnown = true;
  for (const state of states) {
    totalParts += state.progress.totalParts;
    completedParts += state.progress.completedParts;
    downloadedBytes += state.progress.downloadedBytes;
    if (state.progress.totalBytes > 0) {
      totalBytes += state.progress.totalBytes;
    } else {
      allBytesKnown = false;
    }
  }
  return {
    fraction: totalParts > 0 ? Math.min(1, completedParts / totalParts) : 0,
    completedParts,
    totalParts,
    downloadedBytes,
    totalBytes: allBytesKnown ? totalBytes : 0,
  };
};

/**
 * 执行分段下载、解密与组装
 * @param options 流水线参数
 * @returns 组装结果
 */
export const runSegmentPipeline = async (
  options: SegmentPipelineOptions,
): Promise<SegmentPipelineResult> => {
  const states: TrackState[] = options.plan.tracks.map((track) => ({
    track,
    dir: path.join(options.tempDir, trackStream(track)),
    progress: {
      fraction: 0,
      completedParts: 0,
      totalParts: track.segments.length + (track.init ? 1 : 0),
      downloadedBytes: 0,
      totalBytes: 0,
    },
  }));
  if (states.length === 0) {
    throw new Error('媒体下载计划不包含可用轨道');
  }
  for (const state of states) {
    ensureSegmentDir(state.dir);
    const parts = [
      ...(state.track.init ? [state.track.init] : []),
      ...state.track.segments,
    ];
    const known = parts.every((part) => (part.range?.length ?? 0) > 0);
    state.progress.totalBytes = known
      ? parts.reduce((sum, part) => sum + (part.range?.length ?? 0), 0)
      : 0;
  }

  const downloaders = states.map((state) => {
    const extension = state.track.container === 'mpegts' ? '.ts' : '.mp4';
    const downloader = new SegmentDownloader({
      engine: options.engine,
      dir: state.dir,
      concurrency: options.concurrency,
      retries: options.retries,
      headers: options.headers,
      pollScheduler: options.pollScheduler,
      extension,
      onProgress: (progress) => {
        if (!options.isActive()) {
          return;
        }
        state.progress = progress;
        options.onProgress(mergeProgress(states));
      },
    });
    return { downloader, state };
  });
  options.onDownloaders(downloaders.map((item) => item.downloader));

  try {
    await Promise.all(
      downloaders.map(async ({ downloader, state }) => {
        state.download = await downloader.run(state.track);
      }),
    );
  } catch (error) {
    await Promise.allSettled(
      downloaders.map((item) => item.downloader.cancel()),
    );
    throw error;
  }

  for (const state of states) {
    if (!state.download) {
      continue;
    }
    await decryptTrack(state.track, state.download, options.decryptor);
    if (!options.isActive()) {
      throw new Error('媒体任务已停止');
    }
    const extension = state.track.container === 'mpegts' ? 'ts' : 'mp4';
    const outputPath = path.join(
      options.tempDir,
      `${trackStream(state.track)}.${extension}`,
    );
    await assembleSegments({
      outputPath,
      initPath: state.download.initPath,
      partPaths: state.download.partPaths,
    });
    state.assembled = outputPath;
  }

  const videoPath = states.find(
    (state) => trackStream(state.track) === 'video',
  )?.assembled;
  const audioPath = states.find(
    (state) => trackStream(state.track) === 'audio',
  )?.assembled;
  if (!videoPath) {
    throw new Error('媒体分段组装失败');
  }
  return { videoPath, ...(audioPath ? { audioPath } : {}) };
};
