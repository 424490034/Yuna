import { NodeIPCServerUrl } from '../../consts/request';
import { useRequest } from '../../hooks/useRequest';

// 从后端导入类型定义
import type { InitAria2AppRequest } from '../../../../main/utils/nodeServer/server/aria2/app/initAria2App';
import type { LoadConfigData } from '../../../../main/utils/nodeServer/server/aria2/app/loadConfigFromNativeStore';
import type { SavePreferenceRequest } from '../../../../main/utils/nodeServer/server/aria2/app/savePreference';
import type { LoadPreferencesResponse } from '../../../../main/utils/nodeServer/server/aria2/app/loadPreferences';
import type { DirectoryPreferencesResponse } from '../../../../main/utils/nodeServer/server/aria2/app/loadDirectoryPreferences';
import type {
  SaveDirectoryPreferencesRequest,
  SaveDirectoryPreferencesResponse,
} from '../../../../main/utils/nodeServer/server/aria2/app/saveDirectoryPreferences';
import type {
  SaveRestartPreferenceRequest,
  SaveRestartPreferenceResponse,
} from '../../../../main/utils/nodeServer/server/aria2/app/saveRestartPreference';
import type { AppInfoResponse } from '../../../../main/utils/nodeServer/server/aria2/app/getAppInfo';
import type {
  OpenAppFolderRequest,
  OpenAppFolderResponse,
} from '../../../../main/utils/nodeServer/server/aria2/app/openFolder';
import type {
  OpenTaskFolderRequest,
  OpenTaskFolderResponse,
} from '../../../../main/utils/nodeServer/server/aria2/app/openTaskFolder';
import type {
  OpenExternalLinkRequest,
  OpenExternalLinkResponse,
} from '../../../../main/utils/nodeServer/server/aria2/app/openExternal';

export type {
  DirectoryPreferencesResponse,
  LoadPreferencesResponse,
  SaveDirectoryPreferencesRequest,
  SaveDirectoryPreferencesResponse,
  SaveRestartPreferenceRequest,
  SaveRestartPreferenceResponse,
  AppInfoResponse,
  OpenAppFolderRequest,
  OpenAppFolderResponse,
  OpenTaskFolderRequest,
  OpenTaskFolderResponse,
  OpenExternalLinkRequest,
  OpenExternalLinkResponse,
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

// 读取收藏与历史目录偏好
export const useLoadDirectoryPreferences = (manual = false) =>
  useRequest<DirectoryPreferencesResponse, null>(
    {
      url: NodeIPCServerUrl.Aria2LoadDirectoryPreferences,
      method: 'post',
    },
    { manual },
  );

// 保存收藏与历史目录偏好
export const useSaveDirectoryPreferences = (manual = true) =>
  useRequest<SaveDirectoryPreferencesResponse, SaveDirectoryPreferencesRequest>(
    {
      url: NodeIPCServerUrl.Aria2SaveDirectoryPreferences,
      method: 'post',
      data: {},
    },
    { manual },
  );

// 读取应用信息
export const useGetAppInfo = (manual = false) =>
  useRequest<AppInfoResponse, null>(
    {
      url: NodeIPCServerUrl.Aria2GetAppInfo,
      method: 'post',
    },
    { manual },
  );

// 打开应用目录
export const useOpenAppFolder = () =>
  useRequest<OpenAppFolderResponse, OpenAppFolderRequest>(
    {
      url: NodeIPCServerUrl.Aria2OpenAppFolder,
      method: 'post',
      data: { target: 'settings' },
    },
    { manual: true },
  );

// 打开任务文件或目录
export const useOpenTaskFolder = () =>
  useRequest<OpenTaskFolderResponse, OpenTaskFolderRequest>(
    {
      url: NodeIPCServerUrl.Aria2OpenTaskFolder,
      method: 'post',
      data: { path: '' },
    },
    { manual: true },
  );

// 打开外部链接
export const useOpenExternalLink = () =>
  useRequest<OpenExternalLinkResponse, OpenExternalLinkRequest>(
    {
      url: NodeIPCServerUrl.Aria2OpenExternalLink,
      method: 'post',
      data: { url: '' },
    },
    { manual: true },
  );
