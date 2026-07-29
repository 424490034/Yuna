import React, { useCallback, useMemo, useRef } from 'react';
import { DLNAPlaybackState } from '../../types';
import { PlaylistStatusSnapshot } from '../../../../apis/dlna';
import {
  Panel,
  PanelHeader,
  HeaderRight,
  Title,
  StateText,
  RefreshButton,
  PlaylistInfoSection,
  PlaylistInfoRow,
  PlaylistLabel,
  PlaylistValue,
  ButtonRow,
  ActionButton,
  VolumeRow,
  VolumeLabel,
  VolumeRange,
  Hint,
} from './styled';

/** 播放模式中文映射 */
const PLAYLIST_MODE_LABEL: Record<string, string> = {
  normal: '顺序播放',
  repeat_one: '单曲循环',
  repeat_all: '列表循环',
  shuffle: '随机播放',
};

/** 防抖间隔（毫秒） */
const VOLUME_DEBOUNCE_MS = 300;

export type PlaybackPanelProps = {
  playbackState?: DLNAPlaybackState;
  volume?: number;
  supportsVolume?: boolean;
  playlistStatus?: PlaylistStatusSnapshot;
  onPlaybackAction: (action: 'play' | 'pause' | 'stop' | 'seek_forward' | 'seek_backward') => Promise<void>;
  onNextTrack: () => Promise<void>;
  onPrevTrack: () => Promise<void>;
  onSetVolume: (volume: number) => Promise<void>;
  onRefreshSession: () => Promise<void>;
  disabled?: boolean;
};

export const PlaybackPanel: React.FC<PlaybackPanelProps> = ({
  playbackState,
  volume,
  supportsVolume,
  playlistStatus,
  onPlaybackAction,
  onNextTrack,
  onPrevTrack,
  onSetVolume,
  onRefreshSession,
  disabled,
}) => {
  /* 音量防抖定时器 */
  const volumeTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined);

  /* 播放列表是否可用 */
  const hasPlaylist = useMemo(() => playlistStatus?.hasPlaylist ?? false, [playlistStatus]);

  /* 当前播放项标题 */
  const currentTitle = useMemo(
    () => playlistStatus?.currentItem?.mediaTitle ?? playlistStatus?.currentItem?.mediaUrl,
    [playlistStatus],
  );

  /* 队列进度文本 */
  const progressText = useMemo(() => {
    if (!hasPlaylist) {
      return null;
    }
    return `${(playlistStatus?.currentIndex ?? 0) + 1} / ${playlistStatus?.total ?? 0}`;
  }, [hasPlaylist, playlistStatus]);

  /* 播放模式中文标签 */
  const modeLabel = useMemo(() => {
    if (!hasPlaylist || !playlistStatus?.mode) {
      return null;
    }
    return PLAYLIST_MODE_LABEL[playlistStatus.mode] ?? playlistStatus.mode;
  }, [hasPlaylist, playlistStatus]);

  /* 自动轮播状态文本 */
  const autoAdvanceText = useMemo(() => {
    if (!hasPlaylist) {
      return null;
    }
    return playlistStatus?.autoAdvance ? '自动轮播开启' : '自动轮播关闭';
  }, [hasPlaylist, playlistStatus]);

  /* 上一曲/下一曲是否禁用 */
  const trackDisabled = useMemo(
    () => disabled || !hasPlaylist,
    [disabled, hasPlaylist],
  );

  /* 音量变更（防抖） */
  const handleVolumeChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      const next = Number(event.target.value);
      if (Number.isNaN(next)) {
        return;
      }

      if (volumeTimerRef.current) {
        clearTimeout(volumeTimerRef.current);
      }
      volumeTimerRef.current = setTimeout(() => {
        void onSetVolume(next);
      }, VOLUME_DEBOUNCE_MS);
    },
    [onSetVolume],
  );

  return (
    <Panel>
      <PanelHeader>
        <Title>播放控制</Title>
        <HeaderRight>
          <StateText>
            {playbackState?.transportInfo.CurrentTransportState ?? '未获取状态'}
          </StateText>
          <RefreshButton
            onClick={() => void onRefreshSession()}
            disabled={disabled}
            title="刷新状态"
          >
            刷新
          </RefreshButton>
        </HeaderRight>
      </PanelHeader>

      {hasPlaylist ? (
        <PlaylistInfoSection>
          {currentTitle ? (
            <PlaylistInfoRow>
              <PlaylistLabel>正在播放</PlaylistLabel>
              <PlaylistValue>{currentTitle}</PlaylistValue>
            </PlaylistInfoRow>
          ) : null}
          {progressText ? (
            <PlaylistInfoRow>
              <PlaylistLabel>队列进度</PlaylistLabel>
              <PlaylistValue>{progressText}</PlaylistValue>
            </PlaylistInfoRow>
          ) : null}
          {modeLabel ? (
            <PlaylistInfoRow>
              <PlaylistLabel>播放模式</PlaylistLabel>
              <PlaylistValue>{modeLabel}</PlaylistValue>
            </PlaylistInfoRow>
          ) : null}
          {autoAdvanceText ? (
            <PlaylistInfoRow>
              <PlaylistLabel>轮播状态</PlaylistLabel>
              <PlaylistValue>{autoAdvanceText}</PlaylistValue>
            </PlaylistInfoRow>
          ) : null}
        </PlaylistInfoSection>
      ) : null}

      <ButtonRow>
        <ActionButton onClick={() => void onPlaybackAction('play')} disabled={disabled}>播放</ActionButton>
        <ActionButton onClick={() => void onPlaybackAction('pause')} disabled={disabled}>暂停</ActionButton>
        <ActionButton onClick={() => void onPlaybackAction('stop')} disabled={disabled}>停止</ActionButton>
        <ActionButton onClick={() => void onPrevTrack()} disabled={trackDisabled} title={trackDisabled ? '当前设备不支持播放列表' : undefined}>上一曲</ActionButton>
        <ActionButton onClick={() => void onNextTrack()} disabled={trackDisabled} title={trackDisabled ? '当前设备不支持播放列表' : undefined}>下一曲</ActionButton>
      </ButtonRow>

      {!hasPlaylist ? (
        <Hint>当前设备不支持播放列表，上一曲/下一曲不可用。</Hint>
      ) : null}

      {supportsVolume ? (
        <VolumeRow>
          <VolumeLabel>音量 {typeof volume === 'number' ? volume : '--'}</VolumeLabel>
          <VolumeRange
            type="range"
            min={0}
            max={100}
            value={typeof volume === 'number' ? volume : 50}
            disabled={disabled}
            onChange={handleVolumeChange}
          />
        </VolumeRow>
      ) : (
        <Hint>当前设备不支持音量控制。</Hint>
      )}
    </Panel>
  );
};
