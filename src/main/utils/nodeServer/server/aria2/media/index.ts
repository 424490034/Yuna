import type { LogicFuncProps } from '../../../router';
import { NodeIPCServerUrl } from '../../../consts/router';
import {
  getSharedMediaDownloader,
  type MediaDownloadTask,
} from '../../../../downloadBridge/mediaDownload';

/** 查询媒体下载任务响应 */
export interface ListMediaDownloadsResponse {
  /** 任务列表 */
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

/** 媒体下载路由 */
export const mediaDownloadRouter = {
  [NodeIPCServerUrl.Aria2MediaDownloads]: listMediaDownloads,
  [NodeIPCServerUrl.Aria2MediaDownloadCancel]: cancelMediaDownload,
};
