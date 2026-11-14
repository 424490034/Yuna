import { randomUUID } from 'node:crypto';
import { createTorrent } from './createTorrent';
import type {
  TorrentBuildResult,
  TorrentJobRequest,
  TorrentJobResult,
  TorrentJobSnapshot,
  TorrentProgress,
} from './types';

/** 已完成作业保留时长 */
const JOB_TTL = 30 * 60 * 1000;

/** 作业内部记录 */
interface TorrentJobRecord {
  /** 作业标识 */
  id: string;
  /** 创建时间 */
  createdAt: number;
  /** 取消控制器 */
  controller: AbortController;
  /** 当前状态 */
  state: TorrentJobSnapshot['state'];
  /** 当前进度 */
  progress: TorrentProgress;
  /** 构建结果 */
  result?: TorrentBuildResult;
  /** 失败原因 */
  error?: string;
  /** 来源绝对路径 */
  sourcePath: string;
  /** 来源是否为目录 */
  directory: boolean;
}

/** 作业存储 */
const jobs = new Map<string, TorrentJobRecord>();

/**
 * 清理过期作业
 */
const pruneJobs = (): void => {
  const now = Date.now();
  jobs.forEach((job, id) => {
    if (job.state === 'hashing') {
      return;
    }
    if (now - job.createdAt > JOB_TTL) {
      jobs.delete(id);
    }
  });
};

/**
 * 构建作业结果摘要
 * @param result 构建结果
 * @returns 作业结果摘要
 */
const toJobResult = (result: TorrentBuildResult): TorrentJobResult => ({
  name: result.name,
  infoHash: result.infoHash,
  totalSize: result.totalSize,
  directory: result.directory,
  fileCount: result.fileCount,
  pieceCount: result.pieceCount,
  pieceLength: result.pieceLength,
});

/**
 * 将内部记录转换为可返回快照
 * @param job 作业记录
 * @returns 作业快照
 */
const toSnapshot = (job: TorrentJobRecord): TorrentJobSnapshot => {
  if (job.state === 'ready' && job.result) {
    return {
      id: job.id,
      state: 'ready',
      progress: job.progress,
      result: toJobResult(job.result),
    };
  }
  if (job.state === 'failed') {
    return {
      id: job.id,
      state: 'failed',
      progress: job.progress,
      error: job.error ?? '创建种子失败',
    };
  }
  if (job.state === 'cancelled') {
    return { id: job.id, state: 'cancelled', progress: job.progress };
  }
  return { id: job.id, state: 'hashing', progress: job.progress };
};

/**
 * 启动种子创建作业
 * @param request 作业请求
 * @returns 作业标识
 */
export const startTorrentJob = (
  request: TorrentJobRequest,
): { id: string } => {
  pruneJobs();
  const id = randomUUID();
  const controller = new AbortController();
  const job: TorrentJobRecord = {
    id,
    createdAt: Date.now(),
    controller,
    state: 'hashing',
    progress: { processed: 0, total: 0, currentFile: '' },
    sourcePath: request.source.path,
    directory: request.source.kind === 'directory',
  };
  jobs.set(id, job);
  void createTorrent(
    {
      ...(request.options ?? {}),
      sourcePath: request.source.path,
      sourceKind: request.source.kind,
    },
    {
      signal: controller.signal,
      picked: request.picked,
      onProgress: (progress) => {
        if (job.state === 'hashing') {
          job.progress = progress;
        }
      },
    },
  )
    .then((result) => {
      if (controller.signal.aborted) {
        job.state = 'cancelled';
        return;
      }
      job.result = result;
      job.progress = {
        processed: result.totalSize,
        total: result.totalSize,
        currentFile: '',
      };
      job.state = 'ready';
    })
    .catch((error: unknown) => {
      if (controller.signal.aborted) {
        job.state = 'cancelled';
        return;
      }
      job.state = 'failed';
      job.error = error instanceof Error ? error.message : String(error);
    });
  return { id };
};

/**
 * 查询作业状态
 * @param id 作业标识
 * @returns 作业快照
 */
export const queryTorrentJob = (id: string): TorrentJobSnapshot | null => {
  pruneJobs();
  const job = jobs.get(id);
  return job ? toSnapshot(job) : null;
};

/**
 * 取消作业
 * @param id 作业标识
 * @returns 是否取消成功
 */
export const cancelTorrentJob = (id: string): { cancelled: boolean } => {
  const job = jobs.get(id);
  if (!job || job.state !== 'hashing') {
    return { cancelled: false };
  }
  job.controller.abort();
  job.state = 'cancelled';
  return { cancelled: true };
};

/**
 * 获取可导出的种子构建结果
 * @param id 作业标识
 * @returns 构建结果或空
 */
export const getTorrentArtifact = (id: string): TorrentBuildResult | null => {
  const job = jobs.get(id);
  if (!job || job.state !== 'ready') {
    return null;
  }
  return job.result ?? null;
};

/**
 * 获取作业来源信息
 * @param id 作业标识
 * @returns 来源信息
 */
export const getTorrentJobSource = (
  id: string,
): { sourcePath: string; directory: boolean } | null => {
  const job = jobs.get(id);
  if (!job) {
    return null;
  }
  return { sourcePath: job.sourcePath, directory: job.directory };
};

/**
 * 释放作业占用的种子字节
 * @param id 作业标识
 */
export const releaseTorrentJob = (id: string): void => {
  const job = jobs.get(id);
  if (!job) {
    return;
  }
  job.result = undefined;
  job.state = 'cancelled';
  jobs.delete(id);
};
