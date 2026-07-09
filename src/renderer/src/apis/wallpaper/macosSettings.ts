import {
  MacOSWallpaperSettingsModel,
  MacOSQuickDockModel,
  MacOSWallpaperSettingsUpdateRequest,
  MacOSWallpaperSettingsResetRequest,
  MacOSQuickDockQueryRequest,
  MacOSQuickDockAddRequest,
  MacOSQuickDockRemoveRequest,
  MacOSQuickDockReorderRequest,
} from '../../../../main/utils/nodeServer/types/wallpaper/macosSettings';
import { NodeIPCServerUrl } from '../../consts/request';
import { useRequest } from '../../hooks/useRequest';

// info 查询macOS壁纸设置
export const useMacOSSettingsQuery = () =>
  useRequest<{ data: MacOSWallpaperSettingsModel }, { wallpaperId: string }>(
    {
      url: NodeIPCServerUrl.MacOSWallpaperSettingsQuery,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info 更新macOS壁纸设置
export const useMacOSSettingsUpdate = () =>
  useRequest<
    { data: MacOSWallpaperSettingsModel },
    MacOSWallpaperSettingsUpdateRequest
  >(
    {
      url: NodeIPCServerUrl.MacOSWallpaperSettingsUpdate,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info 重置macOS壁纸设置
export const useMacOSSettingsReset = () =>
  useRequest<
    { data: MacOSWallpaperSettingsModel },
    MacOSWallpaperSettingsResetRequest
  >(
    {
      url: NodeIPCServerUrl.MacOSWallpaperSettingsReset,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info 切换快捷应用同步模式
export const useMacOSSettingsSyncToggle = () =>
  useRequest<
    { data: MacOSWallpaperSettingsModel },
    { wallpaperId: string; syncEnabled: boolean }
  >(
    {
      url: NodeIPCServerUrl.MacOSWallpaperSettingsSyncToggle,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info 查询快捷方式
export const useMacOSQuickDockQuery = () =>
  useRequest<{ data: MacOSQuickDockModel[] }, MacOSQuickDockQueryRequest>(
    {
      url: NodeIPCServerUrl.MacOSQuickDockQuery,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info 添加快捷方式
export const useMacOSQuickDockAdd = () =>
  useRequest<{ data: MacOSQuickDockModel[] }, MacOSQuickDockAddRequest>(
    {
      url: NodeIPCServerUrl.MacOSQuickDockAdd,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info 移除快捷方式
export const useMacOSQuickDockRemove = () =>
  useRequest<{ data: MacOSQuickDockModel[] }, MacOSQuickDockRemoveRequest>(
    {
      url: NodeIPCServerUrl.MacOSQuickDockRemove,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info 排序快捷方式
export const useMacOSQuickDockReorder = () =>
  useRequest<{ data: MacOSQuickDockModel[] }, MacOSQuickDockReorderRequest>(
    {
      url: NodeIPCServerUrl.MacOSQuickDockReorder,
      method: 'post',
    },
    {
      manual: true,
    },
  );
