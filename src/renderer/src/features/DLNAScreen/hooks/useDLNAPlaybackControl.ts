import { useCallback } from 'react';
import { message } from 'antd';
import {
  useDLNAControlPlayback,
  useDLNAPlaylistNext,
  useDLNAPlaylistPrev,
  useDLNASetVolume,
} from '../../../apis/dlna';

/** 播放动作参数 */
type PlaybackActionParams = {
  deviceLocation: string;
  action: 'play' | 'pause' | 'stop' | 'seek_forward' | 'seek_backward';
  onRefreshSession: () => Promise<void>;
};

/** 切换曲目参数 */
type TrackChangeParams = {
  deviceLocation: string;
  onRefreshSession: () => Promise<void>;
};

/** 音量调节参数 */
type VolumeChangeParams = {
  deviceLocation: string;
  volume: number;
  onVolumeApplied: (volume: number) => void;
  onRefreshSession: () => Promise<void>;
};

/** 播放控制子hook返回类型 */
export type DLNAPlaybackControlContext = {
  /** 控制操作加载中 */
  controlLoading: boolean;
  /* 执行播放动作 */
  playbackAction: (params: PlaybackActionParams) => Promise<void>;
  /* 下一曲 */
  nextTrack: (params: TrackChangeParams) => Promise<void>;
  /* 上一曲 */
  prevTrack: (params: TrackChangeParams) => Promise<void>;
  /* 设置音量 */
  setSessionVolume: (params: VolumeChangeParams) => Promise<void>;
};

/** 播放控制子hook：负责播放/暂停/停止/上下曲/音量 */
export const useDLNAPlaybackControl = (): DLNAPlaybackControlContext => {
  /* API hooks */
  const [controlState, controlPlayback] = useDLNAControlPlayback();
  const [nextState, playlistNext] = useDLNAPlaylistNext();
  const [prevState, playlistPrev] = useDLNAPlaylistPrev();
  const [setVolumeState, setVolume] = useDLNASetVolume();

  /* 执行播放动作 */
  const playbackAction = useCallback(
    async (params: PlaybackActionParams) => {
      if (!params.deviceLocation) {
        message.warning('请先选择设备');
        return;
      }

      await controlPlayback({
        data: { deviceLocation: params.deviceLocation, action: params.action },
      });
      await params.onRefreshSession();
    },
    [controlPlayback],
  );

  /* 下一曲 */
  const nextTrack = useCallback(
    async (params: TrackChangeParams) => {
      if (!params.deviceLocation) {
        message.warning('请先选择设备');
        return;
      }

      await playlistNext({ data: { deviceLocation: params.deviceLocation } });
      await params.onRefreshSession();
    },
    [playlistNext],
  );

  /* 上一曲 */
  const prevTrack = useCallback(
    async (params: TrackChangeParams) => {
      if (!params.deviceLocation) {
        message.warning('请先选择设备');
        return;
      }

      await playlistPrev({ data: { deviceLocation: params.deviceLocation } });
      await params.onRefreshSession();
    },
    [playlistPrev],
  );

  /* 设置音量 */
  const setSessionVolume = useCallback(
    async (params: VolumeChangeParams) => {
      if (!params.deviceLocation) {
        message.warning('请先选择设备');
        return;
      }

      await setVolume({
        data: { deviceLocation: params.deviceLocation, volume: params.volume },
      });
      params.onVolumeApplied(params.volume);
      await params.onRefreshSession();
    },
    [setVolume],
  );

  return {
    controlLoading: controlState.loading || setVolumeState.loading || nextState.loading || prevState.loading,
    playbackAction,
    nextTrack,
    prevTrack,
    setSessionVolume,
  };
};
