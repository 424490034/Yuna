import { NodeIPCServerUrl } from '../../consts/request';
import { useRequest } from '../../hooks/useRequest';
import type { GetClipboardHistoryResponse } from '../../../../main/utils/nodeServer/server/clipboard/history';
import type { ReplayClipboardResponse } from '../../../../main/utils/nodeServer/server/clipboard/replay';
import type { WriteFilesResponse } from '../../../../main/utils/nodeServer/server/clipboard/writeFiles';

export type ClipboardHistoryItem = GetClipboardHistoryResponse['list'][number];

// 获取剪贴板历史记录
export const useClipboardHistory = (manual: boolean = false) =>
  useRequest<GetClipboardHistoryResponse>(
    {
      url: NodeIPCServerUrl.ClipboardHistory,
      method: 'post',
    },
    {
      manual,
    },
  );

// 写入文件到剪贴板
export const useWriteClipboardFiles = () =>
  useRequest<WriteFilesResponse, { files: string[] }>(
    {
      url: NodeIPCServerUrl.ClipboardWriteFiles,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// 统一回放剪贴板记录
export const useReplayClipboard = () =>
  useRequest<ReplayClipboardResponse, { id: string }>(
    {
      url: NodeIPCServerUrl.ClipboardReplay,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// 写入图片到剪贴板
export const useWriteClipboardImage = () =>
  useRequest<boolean, { image: string }>(
    {
      url: NodeIPCServerUrl.ClipboardWriteImage,
      method: 'post',
    },
    {
      manual: true,
    },
  );
