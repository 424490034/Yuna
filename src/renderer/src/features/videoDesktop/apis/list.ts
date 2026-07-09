import { VideoDesktopCreateRequest } from '../../../../../main/utils/nodeServer/server/desktopWallpaper/list/add';
import { VideoDesktopBatchCreateRequest } from '../../../../../main/utils/nodeServer/server/desktopWallpaper/list/batchCreate';
import { VideoDesktopDelRequest } from '../../../../../main/utils/nodeServer/server/desktopWallpaper/list/del';
import { VideoDesktopDetailRequest } from '../../../../../main/utils/nodeServer/server/desktopWallpaper/list/detail';
import { VideoDesktopEditRequest } from '../../../../../main/utils/nodeServer/server/desktopWallpaper/list/edit';
import {
  VideoDesktopQueryRequest,
  VideoDesktopQueryResponse,
} from '../../../../../main/utils/nodeServer/server/desktopWallpaper/list/query';
import { DesktopWallpaperModel } from '../../../../../main/utils/nodeServer/types/desktopWallpaper';
import { NodeIPCServerUrl } from '../../../consts/request';
import { usePageRequest } from '../../../hooks/usePageRequest';
import { useRequest } from '../../../hooks/useRequest';

// info 添加壁纸
export const useDesktopWallpaperAdd = () =>
  useRequest<void, VideoDesktopCreateRequest>(
    {
      url: NodeIPCServerUrl.DesktopWallpaperAdd,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info 批量添加壁纸
export const useDesktopWallpaperBatchAdd = () =>
  useRequest<void, VideoDesktopBatchCreateRequest>(
    {
      url: NodeIPCServerUrl.DesktopWallpaperBatchAdd,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info 编辑壁纸
export const useDesktopWallpaperEdit = () =>
  useRequest<void, VideoDesktopEditRequest>(
    {
      url: NodeIPCServerUrl.DesktopWallpaperEdit,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info 删除壁纸
export const useDesktopWallpaperDel = () =>
  useRequest<void, VideoDesktopDelRequest>(
    {
      url: NodeIPCServerUrl.DesktopWallpaperDel,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info 壁纸详情
export const useDesktopWallpaperDetail = () =>
  useRequest<DesktopWallpaperModel, VideoDesktopDetailRequest>(
    {
      url: NodeIPCServerUrl.DesktopWallpaperDetail,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info 列表查询
export const useDesktopWallpaperQuery = (name?: string) =>
  usePageRequest<VideoDesktopQueryResponse, VideoDesktopQueryRequest>({
    url: NodeIPCServerUrl.DesktopWallpaperQuery,
    method: 'post',
    data: {
      name,
      page: 1,
      pageSize: 30,
    },
  });

// info 全列表查询
export const useDesktopWallpaperQueryAll = (name?: string) =>
  usePageRequest<VideoDesktopQueryResponse, VideoDesktopQueryRequest>({
    url: NodeIPCServerUrl.DesktopWallpaperQuery,
    method: 'post',
    data: {
      name,
      page: 1,
      pageSize: 3000,
    },
  });
