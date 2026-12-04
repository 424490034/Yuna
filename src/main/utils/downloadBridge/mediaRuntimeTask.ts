import type { ChildProcess } from 'node:child_process';
import type { SegmentDownloader } from './mediaSegmentDownloader';
import type {
  MediaDownloadRequest,
  MediaDownloadTask,
} from './mediaDownloadTypes';

/** 运行时任务 */
export interface RuntimeTask extends MediaDownloadTask {
  /** 子进程 */
  child?: ChildProcess;
  /** 临时文件 */
  partPath: string;
  /** 原始请求 */
  request: MediaDownloadRequest;
  /** 是否已尝试转码回退 */
  retried: boolean;
  /** 任务代次（防止旧任务事件污染） */
  generation: number;
  /** 临时目录 */
  tempDir?: string;
  /** 分段下载器 */
  segmentDownloaders?: SegmentDownloader[];
  /** 分段阶段 */
  segmentPhase?: 'downloading' | 'assembling' | 'muxing';
  /** 是否已触发过开始通知（防止重试重复通知） */
  startedNotified?: boolean;
}
