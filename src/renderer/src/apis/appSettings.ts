import { NodeIPCServerUrl } from '../consts/request';
import { useRequest } from '../hooks/useRequest';
import type {
  AppSettingsSnapshot,
  CloseAction,
  TrayTheme,
} from '../../../main/utils/appSettings/config';

export type { AppSettingsSnapshot, CloseAction, TrayTheme };

/** 读取应用设置响应 */
export interface LoadAppSettingsResponse {
  /** 应用设置快照 */
  settings: AppSettingsSnapshot;
}

/** 保存应用设置请求 */
export interface SaveAppSettingsRequest {
  /** 待保存的设置补丁 */
  settings: Partial<AppSettingsSnapshot>;
}

/** 保存应用设置响应 */
export interface SaveAppSettingsResponse {
  /** 保存后的完整设置 */
  settings: AppSettingsSnapshot;
  /** 是否需要重启应用 */
  restartRequired: boolean;
}

/** 重启应用响应 */
export interface RestartAppResponse {
  /** 是否已触发重启 */
  restarting: boolean;
}

/** 读取宿主应用级设置 */
export const useLoadAppSettings = (manual = false) =>
  useRequest<LoadAppSettingsResponse, null>(
    {
      url: NodeIPCServerUrl.AppSettingsLoad,
      method: 'post',
    },
    { manual },
  );

/** 保存宿主应用级设置 */
export const useSaveAppSettings = () =>
  useRequest<SaveAppSettingsResponse, SaveAppSettingsRequest>(
    {
      url: NodeIPCServerUrl.AppSettingsSave,
      method: 'post',
      data: { settings: {} },
    },
    { manual: true },
  );

/** 重启宿主应用 */
export const useRestartApp = () =>
  useRequest<RestartAppResponse, null>(
    {
      url: NodeIPCServerUrl.AppRestart,
      method: 'post',
    },
    { manual: true },
  );
