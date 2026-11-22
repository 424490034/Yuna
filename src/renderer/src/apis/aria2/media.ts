import { NodeIPCServerUrl } from '../../consts/request';
import { useRequest } from '../../hooks/useRequest';
import type {
  CancelMediaDownloadRequest,
  CancelMediaDownloadResponse,
  ClearMediaDownloadsResponse,
  ControlMediaDownloadResponse,
  CreateMediaDownloadRequest,
  CreateMediaDownloadResponse,
  ListMediaDownloadsResponse,
  ListMediaMergeSegmentsRequest,
  ListMediaMergeSegmentsResponse,
  MergeMediaSegmentsRequest,
  MergeMediaSegmentsResponse,
  RetryMediaDownloadResponse,
} from '../../../../main/utils/nodeServer/server/aria2/media';
import type { MediaFfmpegInstallResult } from '../../../../main/utils/downloadBridge/mediaFfmpegInstall';
import type { VideoFfmpegStatusResp } from '../../../../main/utils/nodeServer/server/video/format/ffmpegStatus';

export type { MediaDownloadTask } from '../../../../main/utils/downloadBridge/mediaDownload';
export type {
  ListMediaMergeSegmentsResponse,
  MergeMediaSegmentsResponse,
} from '../../../../main/utils/nodeServer/server/aria2/media';
export type { MediaMergeSegmentInfo } from '../../../../main/utils/downloadBridge/mediaDownload';

// 查询媒体下载任务
export const useListMediaDownloads = () =>
  useRequest<ListMediaDownloadsResponse, null>(
    {
      url: NodeIPCServerUrl.Aria2MediaDownloads,
      method: 'post',
      data: null,
    },
    { manual: true },
  );

// 创建应用内媒体下载任务
export const useCreateMediaDownload = () =>
  useRequest<CreateMediaDownloadResponse, CreateMediaDownloadRequest>(
    {
      url: NodeIPCServerUrl.Aria2MediaCreate,
      method: 'post',
      data: { url: '', dir: '', kind: 'hls' },
    },
    { manual: true },
  );

// 取消媒体下载任务
export const useCancelMediaDownload = () =>
  useRequest<CancelMediaDownloadResponse, CancelMediaDownloadRequest>(
    {
      url: NodeIPCServerUrl.Aria2MediaDownloadCancel,
      method: 'post',
      data: { id: '' },
    },
    { manual: true },
  );

// 暂停媒体下载任务
export const usePauseMediaDownload = () =>
  useRequest<ControlMediaDownloadResponse, CancelMediaDownloadRequest>(
    {
      url: NodeIPCServerUrl.Aria2MediaDownloadPause,
      method: 'post',
      data: { id: '' },
    },
    { manual: true },
  );

// 恢复媒体下载任务
export const useResumeMediaDownload = () =>
  useRequest<ControlMediaDownloadResponse, CancelMediaDownloadRequest>(
    {
      url: NodeIPCServerUrl.Aria2MediaDownloadResume,
      method: 'post',
      data: { id: '' },
    },
    { manual: true },
  );

// 重试失败或取消的媒体下载任务
export const useRetryMediaDownload = () =>
  useRequest<RetryMediaDownloadResponse, CancelMediaDownloadRequest>(
    {
      url: NodeIPCServerUrl.Aria2MediaDownloadRetry,
      method: 'post',
      data: { id: '' },
    },
    { manual: true },
  );

/** 清理已结束的媒体下载任务 */
export const useClearMediaDownloads = () =>
  useRequest<ClearMediaDownloadsResponse, null>(
    {
      url: NodeIPCServerUrl.Aria2MediaDownloadClear,
      method: 'post',
      data: null,
    },
    { manual: true },
  );

/** 查询任务可手动合并的分片 */
export const useListMediaMergeSegments = () =>
  useRequest<ListMediaMergeSegmentsResponse, ListMediaMergeSegmentsRequest>(
    {
      url: NodeIPCServerUrl.Aria2MediaMergeSegments,
      method: 'post',
      data: { id: '' },
    },
    { manual: true },
  );

/** 手动合并任务分片 */
export const useMergeMediaSegments = () =>
  useRequest<MergeMediaSegmentsResponse, MergeMediaSegmentsRequest>(
    {
      url: NodeIPCServerUrl.Aria2MediaMerge,
      method: 'post',
      data: { id: '', segments: [] },
    },
    { manual: true },
  );

/** 查询 FFmpeg 运行时状态 */
export const useGetMediaToolsStatus = (manual = false) =>
  useRequest<VideoFfmpegStatusResp, null>(
    {
      url: NodeIPCServerUrl.VideoFfmpegStatus,
      method: 'post',
    },
    { manual },
  );

/** 检测并按需安装 FFmpeg */
export const useInstallMediaFfmpeg = () =>
  useRequest<MediaFfmpegInstallResult, null>(
    {
      url: NodeIPCServerUrl.Aria2MediaToolsInstall,
      method: 'post',
      data: null,
    },
    { manual: true },
  );
