import { NodeIPCServerUrl } from '../../consts/request';
import { useRequest } from '../../hooks/useRequest';

// 从后端导入类型定义
import type { InitAria2AppRequest } from '../../../../main/utils/nodeServer/server/aria2/app/initAria2App';
import type { LoadConfigData } from '../../../../main/utils/nodeServer/server/aria2/app/loadConfigFromNativeStore';
import type { SavePreferenceRequest } from '../../../../main/utils/nodeServer/server/aria2/app/savePreference';
import type { LoadPreferencesResponse } from '../../../../main/utils/nodeServer/server/aria2/app/loadPreferences';
import type {
  SaveRestartPreferenceRequest,
  SaveRestartPreferenceResponse,
} from '../../../../main/utils/nodeServer/server/aria2/app/saveRestartPreference';

export type {
  LoadPreferencesResponse,
  SaveRestartPreferenceRequest,
  SaveRestartPreferenceResponse,
};

// 初始化Aria2应用
export const useInitAria2App = (initConfig: InitAria2AppRequest) =>
  useRequest<void, InitAria2AppRequest>({
    url: NodeIPCServerUrl.Aria2InitApp,
    method: 'post',
    data: initConfig,
  });

// 退出Aria2应用
export const useQuitAria2App = () =>
  useRequest<void, null>({
    url: NodeIPCServerUrl.Aria2QuitApp,
    method: 'post',
  });

// 加载配置
export const useLoadConfig = (manual = false) =>
  useRequest<LoadConfigData, null>(
    {
      url: NodeIPCServerUrl.Aria2LoadConfig,
      method: 'post',
    },
    {
      manual,
    },
  );

// 保存偏好设置
export const useSavePreference = (
  initConfig: SavePreferenceRequest,
  manual = false,
) =>
  useRequest<void, SavePreferenceRequest>(
    {
      url: NodeIPCServerUrl.Aria2SavePreference,
      method: 'post',
      data: initConfig,
    },
    { manual },
  );

// 保存需要重启引擎的配置
export const useSaveRestartPreference = () =>
  useRequest<SaveRestartPreferenceResponse, SaveRestartPreferenceRequest>(
    {
      url: NodeIPCServerUrl.Aria2SaveRestartPreference,
      method: 'post',
      data: { system: {} },
    },
    { manual: true },
  );

// 读取系统与用户偏好
export const useLoadPreferences = (manual = false) =>
  useRequest<LoadPreferencesResponse, null>(
    {
      url: NodeIPCServerUrl.Aria2LoadPreferences,
      method: 'post',
    },
    { manual },
  );
