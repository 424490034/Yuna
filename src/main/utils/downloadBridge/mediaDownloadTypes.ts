import type { ChildProcess } from 'node:child_process';
import type { MediaProbeResult } from '../mediaDownload/probe';
import type { MediaDownloadLimits } from '../mediaDownload/types';
import type { DownloadMediaInfo } from './types';

/** 媒体下载状态 */
export type MediaDownloadStatus =
  | 'queued'
  | 'downloading'
  | 'completed'
  | 'failed'
  | 'cancelled';

/** 媒体下载请求 */
export interface MediaDownloadRequest {
  /** 清单地址 */
  url: string;
  /** 输出目录 */
  dir: string;
  /** 建议文件名 */
  filename?: string;
  /** 来源页面 */
  referrer?: string;
  /** User-Agent */
  userAgent?: string;
  /** 安全请求头 */
  headers?: Record<string, string>;
  /** 媒体信息 */
  media?: DownloadMediaInfo;
}

/** 媒体下载任务快照 */
export interface MediaDownloadTask {
  /** 任务标识 */
  id: string;
  /** 清单地址 */
  url: string;
  /** 媒体类型 */
  kind: 'hls' | 'dash';
  /** 输出路径 */
  outputPath: string;
  /** 文件名 */
  filename: string;
  /** 状态 */
  status: MediaDownloadStatus;
  /** 已下载字节 */
  downloadedBytes: number;
  /** 速率文本 */
  speed: string;
  /** 进度文本 */
  progress: string;
  /** 进度百分比，未知时为 null */
  progressPercent: number | null;
  /** 媒体时长（毫秒） */
  durationMs: number;
  /** 已处理时长（毫秒） */
  processedMs: number;
  /** 错误信息 */
  error: string;
  /** 来源页面 */
  sourcePage: string;
  /** 创建时间 */
  createdAt: number;
  /** 完成时间 */
  finishedAt: number;
}

/** 可注入进程创建函数 */
export type MediaSpawn = (
  command: string,
  args: string[],
  options: { env: NodeJS.ProcessEnv; windowsHide: boolean },
) => ChildProcess;

/** 媒体清单探查器 */
export type MediaProbe = (
  request: MediaDownloadRequest,
  kind: 'hls' | 'dash',
) => Promise<MediaProbeResult>;

/** 媒体下载器参数 */
export interface MediaDownloaderOptions {
  /** 进程创建函数 */
  spawnProcess?: MediaSpawn;
  /** FFmpeg 路径解析 */
  resolveFfmpeg?: () => { ffmpegPath: string; ffmpegEnv: NodeJS.ProcessEnv };
  /** 时间源 */
  now?: () => number;
  /** 任务结束回调 */
  onFinished?: (task: MediaDownloadTask) => void;
  /** 主机解析函数 */
  resolveHost?: (hostname: string) => Promise<string[]>;
  /** 是否允许私网地址 */
  allowPrivateHosts?: boolean;
  /** 清单探查器 */
  probeManifest?: MediaProbe;
  /** 覆盖限制 */
  limits?: Partial<Pick<MediaDownloadLimits, 'maxActiveTasks' | 'maxSegments'>>;
  /** 完成任务保留时长 */
  taskTtlMs?: number;
  /** 最多保留的完成任务数 */
  maxFinishedTasks?: number;
}

/** 媒体下载器 */
export interface MediaDownloader {
  /** 启动下载 */
  start(request: MediaDownloadRequest): Promise<MediaDownloadTask>;
  /** 列出任务 */
  list(): MediaDownloadTask[];
  /** 读取任务 */
  get(id: string): MediaDownloadTask | undefined;
  /** 取消任务 */
  cancel(id: string): boolean;
  /** 释放全部任务 */
  dispose(): void;
}
