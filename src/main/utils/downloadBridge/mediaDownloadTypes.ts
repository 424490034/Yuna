import type { ChildProcess } from 'node:child_process';
import type { MediaProbeResult } from '../mediaDownload/probe';
import type { MediaMergeSegmentInfo } from '../mediaDownload/manualMerge';
import type {
  MediaDownloadLimits,
  MediaDownloadPlan,
} from '../mediaDownload/types';
import type { MediaSegmentEngine, SegmentPollScheduler } from './mediaSegmentEngine';
import type { DownloadMediaInfo } from './types';

/** 媒体下载状态 */
export type MediaDownloadStatus =
  | 'queued'
  | 'downloading'
  | 'paused'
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
  /** 是否因应用重启中断（保留重试所需请求信息） */
  interrupted?: boolean;
  /** 分片总数（分段下载时可用） */
  segmentsTotal?: number;
  /** 已完成分片数（分段下载时可用） */
  segmentsCompleted?: number;
}

/** 持久化媒体任务（含重试所需原始请求） */
export interface PersistedMediaDownloadTask extends MediaDownloadTask {
  /** 原始下载请求 */
  request: MediaDownloadRequest;
}

/** 媒体任务持久化存储 */
export interface MediaTaskStore {
  /**
   * 读取已持久化任务（损坏时降级为空列表）
   * @returns 任务列表
   */
  load(): PersistedMediaDownloadTask[];
  /**
   * 原子写入任务快照（内部串行化）
   * @param tasks 任务列表
   * @returns 写入完成 Promise
   */
  save(tasks: PersistedMediaDownloadTask[]): Promise<void>;
  /**
   * 等待挂起的写入完成
   * @returns 完成 Promise
   */
  flush(): Promise<void>;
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
  /** 任务创建回调 */
  onCreated?: (task: MediaDownloadTask) => void;
  /** 任务首次进入下载回调 */
  onStarted?: (task: MediaDownloadTask) => void;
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
  /** 任务持久化存储 */
  taskStore?: MediaTaskStore;
  /** 分段下载引擎工厂；未提供时退回 FFmpeg 直连下载 */
  createSegmentEngine?: () => MediaSegmentEngine | null;
  /** 媒体分段计划解析器；未提供时退回 FFmpeg 直连下载 */
  resolvePlan?: (
    request: MediaDownloadRequest,
    kind: 'hls' | 'dash',
  ) => Promise<MediaDownloadPlan>;
  /** 分片轮询调度器 */
  segmentPollScheduler?: SegmentPollScheduler;
}

/** 手动合并请求 */
export interface MediaMergeSegmentsRequest {
  /** 任务标识 */
  id: string;
  /** 按确认顺序排列的分片 */
  segments: string[];
  /** 输出文件名 */
  filename?: string;
}

/** 手动合并结果 */
export interface MediaMergeSegmentsResponse {
  /** 任务标识 */
  taskId: string;
  /** 输出完整路径 */
  outputPath: string;
  /** 输出文件名 */
  filename: string;
  /** 合并分片数 */
  segmentCount: number;
  /** 分片总字节 */
  inputBytes: number;
  /** 输出字节 */
  outputBytes: number;
  /** 最新任务列表 */
  tasks: MediaDownloadTask[];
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
  /** 暂停分段下载任务 */
  pause(id: string): Promise<boolean>;
  /** 恢复已暂停的分段下载任务 */
  resume(id: string): Promise<boolean>;
  /** 重试失败或取消的媒体任务 */
  retry(id: string): MediaDownloadTask | null;
  /** 清理已结束任务并返回清理数量 */
  clearFinished(): number;
  /** 列出任务可手动合并的分片 */
  listMergeSegments(id: string): Promise<MediaMergeSegmentInfo[]>;
  /** 手动合并任务分片 */
  mergeSegments(
    request: MediaMergeSegmentsRequest,
  ): Promise<MediaMergeSegmentsResponse>;
  /** 释放全部任务 */
  dispose(): void;
}
