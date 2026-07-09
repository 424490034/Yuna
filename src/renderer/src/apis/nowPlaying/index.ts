import { NodeIPCServerUrl } from '../../consts/request';
import { useRequest } from '../../hooks/useRequest';

import type { NowPlayingGetResponse } from '../../../../main/utils/nodeServer/server/nowPlaying/get';
import type { NowPlayingControlResponse } from '../../../../main/utils/nodeServer/server/nowPlaying/toggle';

// 查询当前系统的 Now Playing 信息（自动请求）
export const useNowPlayingGet = (manual: boolean = false) =>
  useRequest<NowPlayingGetResponse>(
    {
      url: NodeIPCServerUrl.NowPlayingGet,
      method: 'post',
    },
    {
      manual,
    },
  );

// 暂停播放（手动触发）
export const useNowPlayingPause = () =>
  useRequest<NowPlayingControlResponse>(
    {
      url: NodeIPCServerUrl.NowPlayingPause,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// 继续播放（手动触发）
export const useNowPlayingResume = () =>
  useRequest<NowPlayingControlResponse>(
    {
      url: NodeIPCServerUrl.NowPlayingResume,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// 切换播放/暂停（手动触发）
export const useNowPlayingToggle = () =>
  useRequest<NowPlayingControlResponse>(
    {
      url: NodeIPCServerUrl.NowPlayingToggle,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// 下一曲（手动触发）
export const useNowPlayingNext = () =>
  useRequest<NowPlayingControlResponse, null>(
    {
      url: NodeIPCServerUrl.NowPlayingNext,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// 上一曲（手动触发）
export const useNowPlayingPrevious = () =>
  useRequest<NowPlayingControlResponse, null>(
    {
      url: NodeIPCServerUrl.NowPlayingPrevious,
      method: 'post',
    },
    {
      manual: true,
    },
  );
