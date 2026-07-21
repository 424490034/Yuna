// info 本地模型管理前端 API hooks
// info 使用 useRequest 与 nodeServer 通信

import { useRequest } from '../../hooks/useRequest';
import { NodeIPCServerUrl } from '../../consts/request';

/** 本地模型状态响应（含进度百分比） */
interface LocalModelStatusResponse {
  status: string;
  progress?: number;
}

/** 删除本地模型响应 */
interface LocalModelRemoveResponse {
  removed: boolean;
}

/** 查询本地模型状态（手动触发） */
export const useLocalModelStatus = () =>
  useRequest<LocalModelStatusResponse, { kind: string }>(
    { url: NodeIPCServerUrl.LocalModelStatus, method: 'post' },
    { manual: true },
  );

/** 下载本地模型（手动触发） */
export const useLocalModelDownload = () =>
  useRequest<LocalModelStatusResponse, { kind: string }>(
    { url: NodeIPCServerUrl.LocalModelDownload, method: 'post' },
    { manual: true },
  );

/** 取消下载本地模型（手动触发） */
export const useLocalModelCancel = () =>
  useRequest<LocalModelStatusResponse, { kind: string }>(
    { url: NodeIPCServerUrl.LocalModelCancel, method: 'post' },
    { manual: true },
  );

/** 删除本地模型（手动触发） */
export const useLocalModelRemove = () =>
  useRequest<LocalModelRemoveResponse, { kind: string }>(
    { url: NodeIPCServerUrl.LocalModelRemove, method: 'post' },
    { manual: true },
  );
