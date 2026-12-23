// info 本地模型管理 API hooks
// info 统一通过 nodeServer 提供状态查询、下载、取消、删除与下载源设置读写

import { useRequest } from '../../../vendor/renderer/packages/ide/src/hooks/useRequest';
import { NodeIPCServerUrl } from '../../../vendor/renderer/packages/ide/src/consts/request';
import type {
  LocalModelPackClearResult,
  LocalModelPackImportResult,
  LocalModelPackStatus,
} from '../../../vendor/shared/ide/localModelPack';
import type {
  LocalModelClearExternalPayload,
  LocalModelExternalImportResult,
  LocalModelImportPayload,
  LocalModelQuery,
  LocalModelRemovePayload,
  LocalModelSettingsPayload,
  LocalModelStatusPayload,
} from './localModels.types';

/** 查询本地模型状态（手动触发） */
export const useLocalModelStatus = () =>
  useRequest<LocalModelStatusPayload, LocalModelQuery>(
    { url: NodeIPCServerUrl.LocalModelStatus, method: 'post' },
    { manual: true },
  );

/** 下载本地模型（手动触发） */
export const useLocalModelDownload = () =>
  useRequest<LocalModelStatusPayload, LocalModelQuery>(
    { url: NodeIPCServerUrl.LocalModelDownload, method: 'post' },
    { manual: true },
  );

/** 取消下载本地模型（手动触发） */
export const useLocalModelCancel = () =>
  useRequest<LocalModelStatusPayload, LocalModelQuery>(
    { url: NodeIPCServerUrl.LocalModelCancel, method: 'post' },
    { manual: true },
  );

/** 删除本地模型（手动触发） */
export const useLocalModelRemove = () =>
  useRequest<LocalModelRemovePayload, LocalModelQuery>(
    { url: NodeIPCServerUrl.LocalModelRemove, method: 'post' },
    { manual: true },
  );

/** 手动重置本地模型（中断下载并清理残留，手动触发） */
export const useLocalModelReset = () =>
  useRequest<LocalModelStatusPayload, LocalModelQuery>(
    { url: NodeIPCServerUrl.LocalModelReset, method: 'post' },
    { manual: true },
  );

/** 登记外部模型目录（手动触发） */
export const useLocalModelImport = () =>
  useRequest<LocalModelExternalImportResult, LocalModelImportPayload>(
    { url: NodeIPCServerUrl.LocalModelImport, method: 'post' },
    { manual: true },
  );

/** 清除外部模型目录登记（手动触发） */
export const useLocalModelClearExternal = () =>
  useRequest<LocalModelClearExternalPayload, LocalModelQuery>(
    { url: NodeIPCServerUrl.LocalModelClearExternal, method: 'post' },
    { manual: true },
  );

/** 读取本地模型设置（手动触发） */
export const useLocalModelSettingsGet = () =>
  useRequest<LocalModelSettingsPayload, Record<string, never>>(
    { url: NodeIPCServerUrl.LocalModelSettingsGet, method: 'post' },
    { manual: true },
  );

/** 保存本地模型设置（手动触发） */
export const useLocalModelSettingsSave = () =>
  useRequest<LocalModelSettingsPayload, Partial<LocalModelSettingsPayload>>(
    { url: NodeIPCServerUrl.LocalModelSettingsSave, method: 'post' },
    { manual: true },
  );

/** 查询整合包状态（手动触发） */
export const useLocalModelPackStatus = () =>
  useRequest<LocalModelPackStatus, Record<string, never>>(
    { url: NodeIPCServerUrl.LocalModelPackStatus, method: 'post' },
    { manual: true },
  );

/** 导入整合包（手动触发） */
export const useLocalModelPackImport = () =>
  useRequest<LocalModelPackImportResult, { dir: string }>(
    { url: NodeIPCServerUrl.LocalModelPackImport, method: 'post' },
    { manual: true },
  );

/** 清除整合包（手动触发） */
export const useLocalModelPackClear = () =>
  useRequest<LocalModelPackClearResult, Record<string, never>>(
    { url: NodeIPCServerUrl.LocalModelPackClear, method: 'post' },
    { manual: true },
  );
