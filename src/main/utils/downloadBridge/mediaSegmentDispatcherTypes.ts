import type { MediaSegmentEngine } from './mediaSegmentEngine';

/** 分段下载进度 */
export interface SegmentDownloadProgress {
  /** 总进度（0-1） */
  fraction: number;
  /** 已完成分片数 */
  completedParts: number;
  /** 分片总数 */
  totalParts: number;
  /** 已下载字节 */
  downloadedBytes: number;
  /** 总字节，未知时为 0 */
  totalBytes: number;
}

/** 分段下载结果 */
export interface SegmentDownloadResult {
  /** 初始化分片路径 */
  initPath?: string;
  /** 按顺序排列的分片路径 */
  partPaths: string[];
}

/** 调度器参数 */
export interface SegmentDispatcherOptions {
  /** 下载引擎 */
  engine: MediaSegmentEngine;
  /** 分片输出目录 */
  dir: string;
  /** 并发上限 */
  concurrency: number;
  /** 分片重试次数 */
  retries: number;
  /** 附加请求头 */
  headers: Record<string, string>;
  /** 分片扩展名 */
  extension: string;
  /** 进度回调 */
  onProgress: (progress: SegmentDownloadProgress) => void;
  /** 全部完成回调 */
  onDone: () => void;
  /** 失败回调 */
  onError: (error: Error) => void;
}
