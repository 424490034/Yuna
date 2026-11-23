import type { LogicFuncProps } from '../../../router';
import { NodeIPCServerUrl } from '../../../consts/router';
import {
  getSharedMediaDownloader,
  type MediaDownloadTask,
} from '../../../../downloadBridge/mediaDownload';
import {
  installMediaFfmpeg,
  type MediaFfmpegInstallResult,
} from '../../../../downloadBridge/mediaFfmpegInstall';
import { createMediaDownload } from './create';
import {
  listMediaMergeSegments,
  mergeMediaSegments,
} from './merge';

export type {
  CreateMediaDownloadRequest,
  CreateMediaDownloadResponse,
  CreateMediaKind,
} from './create';
export type {
  ListMediaMergeSegmentsRequest,
  ListMediaMergeSegmentsResponse,
  MergeMediaSegmentsRequest,
  MergeMediaSegmentsResponse,
} from './merge';

/** 查询媒体下载任务响应 */
export interface ListMediaDownloadsResponse {
  /** 任务列表 */
  tasks: MediaDownloadTask[];
}

/** 清理媒体下载任务响应 */
export interface ClearMediaDownloadsResponse {
  /** 清理数量 */
  cleared: number;
  /** 最新任务列表 */
  tasks: MediaDownloadTask[];
}

/** 取消媒体下载请求 */
export interface CancelMediaDownloadRequest {
  /** 任务标识 */
  id: string;
}

/** 取消媒体下载响应 */
export interface CancelMediaDownloadResponse {
  /** 是否已取消 */
  ok: boolean;
  /** 最新任务列表 */
  tasks: MediaDownloadTask[];
}

/** 重试媒体下载响应 */
export interface RetryMediaDownloadResponse {
  /** 是否已重新入队 */
  ok: boolean;
  /** 最新任务列表 */
  tasks: MediaDownloadTask[];
}

/** 暂停或恢复媒体下载响应 */
export interface ControlMediaDownloadResponse {
  /** 操作是否生效 */
  ok: boolean;
  /** 最新任务列表 */
  tasks: MediaDownloadTask[];
}

/** 任务标识最大长度 */
const MAX_TASK_ID_LENGTH = 128;

/**
 * 查询媒体下载任务
 * @returns 任务列表
 */
export const listMediaDownloads =
  async (): Promise<ListMediaDownloadsResponse> => ({
    tasks: getSharedMediaDownloader().list(),
  });

/**
 * 取消媒体下载任务
 * @param props 路由参数
 * @returns 取消结果
 */
export const cancelMediaDownload = async (
  props: LogicFuncProps<CancelMediaDownloadRequest, CancelMediaDownloadResponse>,
): Promise<CancelMediaDownloadResponse> => {
  const id = props.requestBody.body?.id;
  if (!id || typeof id !== 'string' || id.length > MAX_TASK_ID_LENGTH) {
    throw new Error('媒体任务标识不合法');
  }
  const downloader = getSharedMediaDownloader();
  const ok = downloader.cancel(id);
  return { ok, tasks: downloader.list() };
};

/**
 * 暂停媒体下载任务
 * @param props 路由参数
 * @returns 暂停结果
 */
export const pauseMediaDownload = async (
  props: LogicFuncProps<
    CancelMediaDownloadRequest,
    ControlMediaDownloadResponse
  >,
): Promise<ControlMediaDownloadResponse> => {
  const id = props.requestBody.body?.id;
  if (!id || typeof id !== 'string' || id.length > MAX_TASK_ID_LENGTH) {
    throw new Error('媒体任务标识不合法');
  }
  const downloader = getSharedMediaDownloader();
  const ok = await downloader.pause(id);
  return { ok, tasks: downloader.list() };
};

/**
 * 恢复媒体下载任务
 * @param props 路由参数
 * @returns 恢复结果
 */
export const resumeMediaDownload = async (
  props: LogicFuncProps<
    CancelMediaDownloadRequest,
    ControlMediaDownloadResponse
  >,
): Promise<ControlMediaDownloadResponse> => {
  const id = props.requestBody.body?.id;
  if (!id || typeof id !== 'string' || id.length > MAX_TASK_ID_LENGTH) {
    throw new Error('媒体任务标识不合法');
  }
  const downloader = getSharedMediaDownloader();
  const ok = await downloader.resume(id);
  return { ok, tasks: downloader.list() };
};

/**
 * 重试失败或取消的媒体下载任务
 * @param props 路由参数
 * @returns 重试结果
 */
export const retryMediaDownload = async (
  props: LogicFuncProps<CancelMediaDownloadRequest, RetryMediaDownloadResponse>,
): Promise<RetryMediaDownloadResponse> => {
  const id = props.requestBody.body?.id;
  if (!id || typeof id !== 'string' || id.length > MAX_TASK_ID_LENGTH) {
    throw new Error('媒体任务标识不合法');
  }
  const downloader = getSharedMediaDownloader();
  const task = downloader.retry(id);
  return { ok: task !== null, tasks: downloader.list() };
};

/**
 * 清理已结束的媒体下载任务
 * @returns 清理结果
 */
export const clearMediaDownloads =
  async (): Promise<ClearMediaDownloadsResponse> => {
    const downloader = getSharedMediaDownloader();
    const cleared = downloader.clearFinished();
    return { cleared, tasks: downloader.list() };
  };

/**
 * 检测并按需安装 FFmpeg
 * @returns 安装结果
 */
export const installMediaTools = async (): Promise<MediaFfmpegInstallResult> =>
  installMediaFfmpeg();

/** 媒体下载路由 */
export const mediaDownloadRouter = {
  [NodeIPCServerUrl.Aria2MediaDownloads]: listMediaDownloads,
  [NodeIPCServerUrl.Aria2MediaCreate]: createMediaDownload,
  [NodeIPCServerUrl.Aria2MediaDownloadCancel]: cancelMediaDownload,
  [NodeIPCServerUrl.Aria2MediaDownloadPause]: pauseMediaDownload,
  [NodeIPCServerUrl.Aria2MediaDownloadResume]: resumeMediaDownload,
  [NodeIPCServerUrl.Aria2MediaDownloadRetry]: retryMediaDownload,
  [NodeIPCServerUrl.Aria2MediaDownloadClear]: clearMediaDownloads,
  [NodeIPCServerUrl.Aria2MediaMergeSegments]: listMediaMergeSegments,
  [NodeIPCServerUrl.Aria2MediaMerge]: mergeMediaSegments,
  [NodeIPCServerUrl.Aria2MediaToolsInstall]: installMediaTools,
};
