import { WallpaperEditControlRequest } from '../../../../../main/utils/nodeServer/server/wallpaper/editControl';
import { WallpaperQueryResponse } from '../../../../../main/utils/nodeServer/server/wallpaper/query';
import { WallpaperQueryRequest } from '../../../../../main/utils/nodeServer/server/wallpaper/query';
import {
  WallpaperStartupRequest,
  WallpaperStartupResponse,
} from '../../../../../main/utils/nodeServer/server/wallpaper/startup';
import { NodeIPCServerUrl } from '../../../consts/request';
import { useRequest } from '../../../hooks/useRequest';

// info 查询项目列表
export const useWallpaperQuery = () =>
  useRequest<WallpaperQueryResponse, WallpaperQueryRequest>(
    {
      url: NodeIPCServerUrl.WallpaperQuery,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info 查询壁纸窗口启动数据
export const useWallpaperStartup = () =>
  useRequest<WallpaperStartupResponse, WallpaperStartupRequest>(
    {
      url: NodeIPCServerUrl.WallpaperStartup,
      method: 'post',
    },
    {
      manual: true,
      autoCancel: false,
    }
  );

// info 视频切换时通知后台
export const useEditNowVideo = () =>
  useRequest<void, WallpaperEditControlRequest>(
    {
      url: NodeIPCServerUrl.DesktopWallpaperEditControl,
      method: 'post',
    },
    {
      manual: true,
      autoCancel: false,
    }
  );
