import { DesktopAssignPlayRequest } from '../../../../../main/utils/nodeServer/server/desktopWallpaper/control/assignPlay';
import { DesktopVideoNextOrBackRequest } from '../../../../../main/utils/nodeServer/server/desktopWallpaper/control/backOrFastForwardVideos';
import {
  DesktopPlayControlEditRequest,
  DesktopPlayControlEditResponse,
} from '../../../../../main/utils/nodeServer/server/desktopWallpaper/control/edit';
import { DesktopEditVolumeRequest } from '../../../../../main/utils/nodeServer/server/desktopWallpaper/control/editAssignVolume';
import {
  DesktopPlayControlEditPlayerListRequest,
  DesktopPlayControlEditPlayerListResponse,
} from '../../../../../main/utils/nodeServer/server/desktopWallpaper/control/editPlayerList';
import { DesktopWallpaperLastVideoRequest } from '../../../../../main/utils/nodeServer/server/desktopWallpaper/control/lastVideo';
import { DesktopWallpaperNextVideoRequest } from '../../../../../main/utils/nodeServer/server/desktopWallpaper/control/nextVideo';
import { DesktopPlayVideoRequest } from '../../../../../main/utils/nodeServer/server/desktopWallpaper/control/playVideo';
import { DesktopPlayControlQueryResponse } from '../../../../../main/utils/nodeServer/server/desktopWallpaper/control/query';
import { NodeIPCServerUrl } from '../../../consts/request';
import { useRequest } from '../../../hooks/useRequest';

export const useDesktopPlayControlQuery = () =>
  useRequest<DesktopPlayControlQueryResponse>(
    {
      url: NodeIPCServerUrl.DesktopPlayControlQuery,
      method: 'post',
    },
    {
      manual: true,
      autoCancel: false,
    },
  );

export const useDesktopPlayControlEdit = () =>
  useRequest<DesktopPlayControlEditResponse, DesktopPlayControlEditRequest>(
    {
      url: NodeIPCServerUrl.DesktopPlayControlEdit,
      method: 'post',
    },
    {
      manual: true,
    },
  );

export const useDesktopVideoLastCheckout = () =>
  useRequest<void, DesktopWallpaperLastVideoRequest>(
    {
      url: NodeIPCServerUrl.DesktopWallpaperLastVideo,
      method: 'post',
    },
    {
      manual: true,
    },
  );

export const useDesktopVideoNextCheckout = () =>
  useRequest<void, DesktopWallpaperNextVideoRequest>(
    {
      url: NodeIPCServerUrl.DesktopWallpaperNextVideo,
      method: 'post',
    },
    {
      manual: true,
    },
  );

export const useDesktopVideoAssignedPlay = () =>
  useRequest<void, DesktopPlayVideoRequest>(
    {
      url: NodeIPCServerUrl.DesktopWallpaperPlayVideo,
      method: 'post',
    },
    {
      manual: true,
    },
  );
// info 调整指定窗口音量
export const useWallpaperAssignedVolume = () =>
  useRequest<void, DesktopEditVolumeRequest>(
    {
      url: NodeIPCServerUrl.DesktopWallpaperEditAssignVolume,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info 播放合辑切换
export const useWallpaperCheckoutPlayerList = () =>
  useRequest<
    DesktopPlayControlEditPlayerListResponse,
    DesktopPlayControlEditPlayerListRequest
  >(
    {
      url: NodeIPCServerUrl.DesktopWallpaperEditPlayerList,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info 播放快进/后退
export const useWallpaperBackOrFastForwardVideos = () =>
  useRequest<void, DesktopVideoNextOrBackRequest>(
    {
      url: NodeIPCServerUrl.DesktopWallpaperFastForwardVideo,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info 指定显示器投放
export const useWallpaperAssignPlayVideo = () =>
  useRequest<void, DesktopAssignPlayRequest>(
    {
      url: NodeIPCServerUrl.DesktopWallpaperAssignPlayVideo,
      method: 'post',
    },
    {
      manual: true,
    },
  );
