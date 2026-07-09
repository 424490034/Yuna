export interface DownloadItemType {
  id: string;
  filename: string;
  progress: number;
  totalSize: string;
  downloadedSize: string;
  speed: string;
  remainingTime: string;
  status:
    | 'downloading'
    | 'waiting'
    | 'stopped'
    | 'paused'
    | 'error'
    | 'completed';
  // 额外信息
  errorMessage?: string;
  errorCode?: string;
  connections?: string;
  uploadSpeed?: string;
  dir?: string;
}

export interface TaskStatus {
  id: string;
  status: 'active' | 'waiting' | 'paused' | 'error' | 'complete' | 'removed';
  totalLength: string;
  completedLength: string;
  downloadSpeed: string;
  connections: string;
  errorCode?: string;
  errorMessage?: string;
}

export interface TaskFile {
  index: string;
  path: string;
  length: string;
  completedLength: string;
  selected: string;
  uris: Array<{
    uri: string;
    status: string;
  }>;
}

// 下载项操作类型
export type DownloadItemAction =
  | 'pause'
  | 'resume'
  | 'restart'
  | 'remove'
  | 'forcePause'
  | 'forceRemove'
  | 'openFolder'
  | 'copyLink'
  | 'info'
  | 'removeTaskResult';
