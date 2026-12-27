import { NodeIPCServerUrl } from '../consts/request';
import { useRequest } from '../hooks/useRequest';
import type {
  AppVersionRpcResponse,
  AutoUpdateRpcResponse,
  AutoUpdateSettings,
  AutoUpdateSettingsRpcResponse,
} from '../features/settings/pages/SystemUpdate/types';

/** 自动更新状态推送通道 */
export const AUTO_UPDATE_STATUS_CHANNEL = 'yuna-shell:autoUpdateStatusChanged';

/** 自动更新 RPC 动作 */
export type AutoUpdateAction =
  | 'auto-update:get-status'
  | 'auto-update:check'
  | 'auto-update:download'
  | 'auto-update:install'
  | 'auto-update:open-folder';

/** 自动更新 RPC 请求体 */
export interface AutoUpdateActionRequest {
  /** RPC 动作名 */
  action: AutoUpdateAction;
}

/** 自动更新 RPC（与 IDE 自动更新面板共用同一后端入口） */
export const useIdeUpdateRpc = (action: AutoUpdateAction) =>
  useRequest<AutoUpdateRpcResponse, AutoUpdateActionRequest>(
    {
      url: NodeIPCServerUrl.IdeUpdateRpc,
      method: 'post',
      data: { action },
    },
    { manual: true },
  );

/** 读取 IDE 设置快照（桌面设置与 IDE 共享持久化） */
export const useGetIdeSettings = () =>
  useRequest<AutoUpdateSettingsRpcResponse, { action: 'get' }>(
    {
      url: NodeIPCServerUrl.IdeSettingsRpc,
      method: 'post',
      data: { action: 'get' },
    },
    { manual: true },
  );

/** 写入自动更新偏好补丁 */
export const useSetIdeAutoUpdateSettings = () =>
  useRequest<
    AutoUpdateSettingsRpcResponse,
    {
      action: 'set';
      settings: { autoUpdate: Partial<AutoUpdateSettings> };
    }
  >(
    {
      url: NodeIPCServerUrl.IdeSettingsRpc,
      method: 'post',
      data: {
        action: 'set',
        settings: { autoUpdate: { enabled: true, allowDifferential: true } },
      },
    },
    { manual: true },
  );

/** 读取当前应用版本 */
export const useAppVersion = () =>
  useRequest<AppVersionRpcResponse, { action: 'app:getVersion' }>(
    {
      url: NodeIPCServerUrl.IdeWorkspaceRpc,
      method: 'post',
      data: { action: 'app:getVersion' },
    },
    { manual: true },
  );
