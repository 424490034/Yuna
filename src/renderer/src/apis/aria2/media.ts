import { NodeIPCServerUrl } from '../../consts/request';
import { useRequest } from '../../hooks/useRequest';
import type {
  CancelMediaDownloadRequest,
  CancelMediaDownloadResponse,
  ListMediaDownloadsResponse,
} from '../../../../main/utils/nodeServer/server/aria2/media';

export type { MediaDownloadTask } from '../../../../main/utils/downloadBridge/mediaDownload';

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
