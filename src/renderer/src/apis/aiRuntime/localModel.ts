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

/** 本地模型请求参数 */
export interface LocalModelQuery {
  /** 模型种类 */
  kind: string;
  /** 语音识别档位 */
  tier?: string;
  /** 语音合成模型标识 */
  modelId?: string;
}

/** 本地模型设置 */
export interface LocalModelSettings {
  /** HuggingFace 兼容镜像地址 */
  hfMirror: string;
}

/** 查询本地模型状态（手动触发） */
export const useLocalModelStatus = () =>
  useRequest<LocalModelStatusResponse, LocalModelQuery>(
    { url: NodeIPCServerUrl.LocalModelStatus, method: 'post' },
    { manual: true },
  );

/** 下载本地模型（手动触发） */
export const useLocalModelDownload = () =>
  useRequest<LocalModelStatusResponse, LocalModelQuery>(
    { url: NodeIPCServerUrl.LocalModelDownload, method: 'post' },
    { manual: true },
  );

/** 取消下载本地模型（手动触发） */
export const useLocalModelCancel = () =>
  useRequest<LocalModelStatusResponse, LocalModelQuery>(
    { url: NodeIPCServerUrl.LocalModelCancel, method: 'post' },
    { manual: true },
  );

/** 删除本地模型（手动触发） */
export const useLocalModelRemove = () =>
  useRequest<LocalModelRemoveResponse, LocalModelQuery>(
    { url: NodeIPCServerUrl.LocalModelRemove, method: 'post' },
    { manual: true },
  );

/** 手动重置本地模型（中断下载并清理残留，手动触发） */
export const useLocalModelReset = () =>
  useRequest<LocalModelStatusResponse, LocalModelQuery>(
    { url: NodeIPCServerUrl.LocalModelReset, method: 'post' },
    { manual: true },
  );

/** 读取本地模型设置（手动触发） */
export const useLocalModelSettingsGet = () =>
  useRequest<LocalModelSettings, Record<string, never>>(
    { url: NodeIPCServerUrl.LocalModelSettingsGet, method: 'post' },
    { manual: true },
  );

/** 保存本地模型设置（手动触发） */
export const useLocalModelSettingsSave = () =>
  useRequest<LocalModelSettings, Partial<LocalModelSettings>>(
    { url: NodeIPCServerUrl.LocalModelSettingsSave, method: 'post' },
    { manual: true },
  );
