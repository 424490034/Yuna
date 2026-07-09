import { VideoDesktopPlayListAddRequest } from '../../../../../main/utils/nodeServer/server/desktopWallpaper/playList/add';
import { VideoDesktopPlayListBindRequest } from '../../../../../main/utils/nodeServer/server/desktopWallpaper/playList/bind';
import { VideoDesktopPlayListDelRequest } from '../../../../../main/utils/nodeServer/server/desktopWallpaper/playList/del';
import { VideoDesktopPlayListDelBindRequest } from '../../../../../main/utils/nodeServer/server/desktopWallpaper/playList/delBind';
import { VideoDesktopPlayListEditRequest } from '../../../../../main/utils/nodeServer/server/desktopWallpaper/playList/edit';
import {
  VideoDesktopPlayListQueryRequest,
  VideoDesktopPlayListQueryResponse,
} from '../../../../../main/utils/nodeServer/server/desktopWallpaper/playList/query';
import { NodeIPCServerUrl } from '../../../consts/request';
import { useRequest } from '../../../hooks/useRequest';

// info 视频列表组新增
export const useWallpaperPlayListAdd = () =>
  useRequest<void, VideoDesktopPlayListAddRequest>(
    {
      url: NodeIPCServerUrl.DesktopWallpaperPlayListAdd,
      method: 'post',
    },
    {
      manual: true,
    }
  );

// info 视频列表组编辑
export const useWallpaperPlayListEdit = () =>
  useRequest<void, VideoDesktopPlayListEditRequest>(
    {
      url: NodeIPCServerUrl.DesktopWallpaperPlayListEdit,
      method: 'post',
    },
    {
      manual: true,
    }
  );

// info 视频列表组查询
export const useWallpaperPlayListQuery = () =>
  useRequest<
    VideoDesktopPlayListQueryResponse,
    VideoDesktopPlayListQueryRequest
  >({
    url: NodeIPCServerUrl.DesktopWallpaperPlayListQuery,
    method: 'post',
    data: {
      page: 1,
      pageSize: 2000,
    },
  });

// info 视频列表组删除
export const useWallpaperPlayListDel = () =>
  useRequest<void, VideoDesktopPlayListDelRequest>(
    {
      url: NodeIPCServerUrl.DesktopWallpaperPlayListDel,
      method: 'post',
    },
    {
      manual: true,
    }
  );

// info 视频绑定到指定列表组
export const useWallpaperVideoBindToPlayList = () =>
  useRequest<void, VideoDesktopPlayListBindRequest>(
    {
      url: NodeIPCServerUrl.DesktopWallpaperPlayListBindAssignVideo,
      method: 'post',
    },
    {
      manual: true,
    }
  );

// info 视频移除指定列表组
export const useWallpaperDelVideoBindToPlayList = () =>
  useRequest<void, VideoDesktopPlayListDelBindRequest>(
    {
      url: NodeIPCServerUrl.DesktopWallpaperPlayListDelAssignVideo,
      method: 'post',
    },
    {
      manual: true,
    }
  );
