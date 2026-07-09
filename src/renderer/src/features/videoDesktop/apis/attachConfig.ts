import { WallpaperAttachConfigQueryResponse } from '../../../../../main/utils/nodeServer/server/desktopWallpaper/attachConfig/query';
import {
  WallpaperAttachConfigEditRequest,
  WallpaperAttachConfigEditResponse,
} from '../../../../../main/utils/nodeServer/server/desktopWallpaper/attachConfig/edit';
import {
  WallpaperDiagnosticRequest,
  WallpaperDiagnosticResponse,
} from '../../../../../main/utils/nodeServer/types/desktopWallpaper/wallpaperAttachConfig';
import {
  WallpaperRebuildWindowRequest,
  WallpaperRebuildWindowResponse,
} from '../../../../../main/utils/nodeServer/types/desktopWallpaper/wallpaperAttachConfig';
import { WallpaperWindowsVersionQueryResponse } from '../../../../../main/utils/nodeServer/server/desktopWallpaper/attachConfig/windowsVersion';
import { NodeIPCServerUrl } from '../../../consts/request';
import { useRequest } from '../../../hooks/useRequest';

// info 查询壁纸窗口附加配置
export const useWallpaperAttachConfigQuery = () =>
  useRequest<WallpaperAttachConfigQueryResponse>({
    url: NodeIPCServerUrl.DesktopWallpaperAttachConfigQuery,
    method: 'post',
  });

// info 编辑壁纸窗口附加配置
export const useWallpaperAttachConfigEdit = () =>
  useRequest<
    WallpaperAttachConfigEditResponse,
    WallpaperAttachConfigEditRequest
  >(
    {
      url: NodeIPCServerUrl.DesktopWallpaperAttachConfigEdit,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info 壁纸诊断功能
export const useWallpaperDiagnostic = () =>
  useRequest<WallpaperDiagnosticResponse, WallpaperDiagnosticRequest>(
    {
      url: NodeIPCServerUrl.DesktopWallpaperAttachConfigDiagnostic,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info 触发壁纸窗口重建
export const useWallpaperRebuildWindow = () =>
  useRequest<WallpaperRebuildWindowResponse, WallpaperRebuildWindowRequest>(
    {
      url: NodeIPCServerUrl.DesktopWallpaperAttachConfigRebuildWindow,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info 查询 Windows 版本信息
export const useWallpaperWindowsVersionQuery = () =>
  useRequest<WallpaperWindowsVersionQueryResponse>({
    url: NodeIPCServerUrl.DesktopWallpaperWindowsVersionQuery,
    method: 'post',
  });
