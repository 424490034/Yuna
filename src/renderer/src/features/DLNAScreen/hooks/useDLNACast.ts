import { useCallback, useState } from 'react';
import { message } from 'antd';
import {
  DLNADevice,
  useDLNACastMedia,
  useDLNACastPlaylist,
  useDLNAResolveMediaUrls,
} from '../../../apis/dlna';
import { VideoCollectionTypeResponse } from '../../../apis/videoCollection';
import { normalizeMediaTitle } from '../utils/normalizeMediaTitle';

/** 单视频投送参数 */
type CastSingleParams = {
  mediaPath: string;
  deviceLocation: string;
  device?: DLNADevice;
  upsertFavoriteDevice: (device: DLNADevice) => void;
  onRefreshSession: () => Promise<void>;
};

/** 视频集投送参数 */
type CastCollectionParams = {
  deviceLocation: string;
  device?: DLNADevice;
  collectionVideos: VideoCollectionTypeResponse['videos'];
  upsertFavoriteDevice: (device: DLNADevice) => void;
  onRefreshSession: () => Promise<void>;
};

/** 投送管理子hook返回类型 */
export type DLNACastContext = {
  /** 当前媒体路径 */
  mediaPath?: string;
  /** 投送加载中 */
  castLoading: boolean;
  /* 修改媒体路径 */
  changeMediaPath: (pathValue?: string) => void;
  /* 投送单视频 */
  castSingle: (params: CastSingleParams) => Promise<void>;
  /* 投送视频集 */
  castCollection: (params: CastCollectionParams) => Promise<void>;
};

/** 投送管理子hook：负责单视频和视频集投送逻辑 */
export const useDLNACast = (): DLNACastContext => {
  /* API hooks */
  const [castMediaState, castMedia] = useDLNACastMedia();
  const [castPlaylistState, castPlaylist] = useDLNACastPlaylist();
  const [resolveState, resolveMediaUrls] = useDLNAResolveMediaUrls();

  /* 当前媒体路径 */
  const [mediaPath, setMediaPath] = useState<string>();

  /* 修改媒体路径 */
  const changeMediaPath = useCallback((pathValue?: string) => {
    setMediaPath(pathValue);
  }, []);

  /* 投送单视频 */
  const castSingle = useCallback(
    async (params: CastSingleParams) => {
      if (!params.deviceLocation) {
        message.warning('请先选择设备');
        return;
      }

      try {
        const resolvedResponse = await resolveMediaUrls({ data: { paths: [params.mediaPath] } });
        const resolvedItems = resolvedResponse?.data?.items ?? [];
        const first = resolvedItems[0];
        if (!first) {
          message.error('媒体解析失败');
          return;
        }

        await castMedia({
          data: {
            deviceLocation: params.deviceLocation,
            mediaUrl: first.mediaUrl,
            mediaTitle: first.mediaTitle ?? normalizeMediaTitle(params.mediaPath),
          },
        });
        if (params.device) {
          params.upsertFavoriteDevice(params.device);
        }
        message.success('已投送该视频');
        await params.onRefreshSession();
      } catch {
        message.error('单视频投送失败');
      }
    },
    [castMedia, resolveMediaUrls],
  );

  /* 投送视频集 */
  const castCollection = useCallback(
    async (params: CastCollectionParams) => {
      if (!params.deviceLocation) {
        message.warning('请先选择设备');
        return;
      }

      if (!params.collectionVideos.length) {
        message.warning('当前视频集没有可投送内容');
        return;
      }

      try {
        const paths = params.collectionVideos
          .map((video) => video.videoPath)
          .filter((pathValue): pathValue is string => Boolean(pathValue));

        if (!paths.length) {
          message.warning('当前视频集没有可投送路径');
          return;
        }

        const resolvedResponse = await resolveMediaUrls({ data: { paths } });
        const items = resolvedResponse?.data?.items ?? [];
        if (!items.length) {
          message.error('媒体解析失败');
          return;
        }

        if (params.device?.supportsPlaylist) {
          await castPlaylist({
            data: {
              deviceLocation: params.deviceLocation,
              items,
              autoAdvance: true,
              mode: 'normal',
            },
          });
          if (params.device) {
            params.upsertFavoriteDevice(params.device);
          }
          message.success('已开始播放视频集');
          await params.onRefreshSession();
          return;
        }

        const first = items[0];
        await castMedia({
          data: {
            deviceLocation: params.deviceLocation,
            mediaUrl: first.mediaUrl,
            mediaTitle: first.mediaTitle,
          },
        });
        if (params.device) {
          params.upsertFavoriteDevice(params.device);
        }
        message.info('设备不支持播放列表，已投送首个视频');
        await params.onRefreshSession();
      } catch {
        message.error('视频集投送失败');
      }
    },
    [castMedia, castPlaylist, resolveMediaUrls],
  );

  return {
    mediaPath,
    castLoading: castMediaState.loading || castPlaylistState.loading || resolveState.loading,
    changeMediaPath,
    castSingle,
    castCollection,
  };
};
