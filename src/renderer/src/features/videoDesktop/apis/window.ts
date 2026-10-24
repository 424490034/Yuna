import { WallpaperWindowsQueryResponse } from '../../../../../main/utils/nodeServer/types/desktopWallpaper/wallpaperWindow';
import { NodeIPCServerUrl } from '../../../consts/request';
import { useRequest } from '../../../hooks/useRequest';

// info 查询壁纸窗口列表
export const useWallpaperWindowsQuery = () =>
  useRequest<WallpaperWindowsQueryResponse>({
    url: NodeIPCServerUrl.DesktopWallpaperWindowsQuery,
    method: 'post',
  });
