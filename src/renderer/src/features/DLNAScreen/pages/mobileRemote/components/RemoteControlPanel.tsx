import { Slider } from 'antd';
import { GoEnd, GoStart, LeftOne, PauseOne, PlayOne, Power, RightOne } from '@icon-park/react';
import { useCallback, useEffect, useState } from 'react';
import { IconPack } from '../../../../../components/Icon';
import {
  MutedText,
  PlaybackInfo,
  RemoteActionButton,
  RemoteActionRow,
  RemoteDpad,
  RemoteDpadButton,
  RemoteHeader,
  RemotePad,
  RemoteShell,
  RemoteTitle,
  StatusText,
  VolumeLabel,
  VolumePanel,
} from '../styled';
import type { DLNADevice, DLNARemoteGetPlaybackStatusResponse, PlaylistStatusSnapshot } from '../../../../../apis/dlna';
import type { RemoteThemePalette } from '../types';

/** 播放控制面板属性 */
type RemoteControlPanelProps = {
  palette: RemoteThemePalette;
  selectedDevice?: DLNADevice;
  selectedDeviceLocation?: string;
  playbackStatus?: DLNARemoteGetPlaybackStatusResponse['transportInfo'];
  playlistStatus?: PlaylistStatusSnapshot;
  volume?: number;
  controlLoading: boolean;
  onSeekBackward: () => void;
  onPlay: () => void;
  onPause: () => void;
  onSeekForward: () => void;
  onStop: () => void;
  onPrev: () => void;
  onNext: () => void;
  onVolumeChange: (nextVolume: number) => void;
};

/** 手机遥控器播放控制面板 */
export const RemoteControlPanel = ({
  palette,
  selectedDevice,
  selectedDeviceLocation,
  playbackStatus,
  playlistStatus,
  volume,
  controlLoading,
  onSeekBackward,
  onPlay,
  onPause,
  onSeekForward,
  onStop,
  onPrev,
  onNext,
  onVolumeChange,
}: RemoteControlPanelProps) => {
  /** 当前是否正在播放 */
  const isPlaying = playbackStatus?.CurrentTransportState === 'PLAYING';

  /** 当前是否有活跃播放列表 */
  const hasPlaylist = playlistStatus?.hasPlaylist === true;

  /** 当前是否为暗色主题 */
  const isDarkTheme = palette.page === '#0f172a';

  /** 非中心图标颜色 */
  const iconColor = isDarkTheme ? '#f8fafc' : '#111827';

  /** 音量面板当前值 */
  const [draftVolume, setDraftVolume] = useState(volume ?? 0);

  /** 同步外部音量 */
  useEffect(() => {
    setDraftVolume(volume ?? 0);
  }, [volume]);

  /** 提交音量 */
  const handleVolumeCommit = useCallback(
    (nextVolume: number) => {
      setDraftVolume(nextVolume);
      onVolumeChange(nextVolume);
    },
    [onVolumeChange],
  );

  return (
    <RemoteShell $palette={palette}>
      <RemoteHeader>
        <RemoteTitle $palette={palette}>播放控制</RemoteTitle>
        <StatusText $palette={palette}>{playbackStatus?.CurrentTransportState ?? '未获取状态'}</StatusText>
      </RemoteHeader>
      <RemotePad>
        <RemoteDpad $palette={palette}>
          <RemoteDpadButton
            $area="up"
            $palette={palette}
            aria-label="快退"
            disabled={controlLoading || !selectedDeviceLocation}
            onClick={onSeekBackward}
          >
            <IconPack Comp={GoStart} size={28} color={iconColor} theme="filled" />
          </RemoteDpadButton>
          <RemoteDpadButton
            $area="left"
            $palette={palette}
            aria-label="上一曲"
            disabled={controlLoading || !selectedDeviceLocation || !hasPlaylist}
            onClick={onPrev}
          >
            <IconPack Comp={LeftOne} size={26} color={iconColor} theme="filled" />
          </RemoteDpadButton>
          <RemoteDpadButton
            $area="center"
            $palette={palette}
            aria-label={isPlaying ? '暂停' : '播放'}
            disabled={controlLoading || !selectedDeviceLocation}
            onClick={isPlaying ? onPause : onPlay}
          >
            <IconPack Comp={isPlaying ? PauseOne : PlayOne} size={34} color="white" theme="filled" />
          </RemoteDpadButton>
          <RemoteDpadButton
            $area="right"
            $palette={palette}
            aria-label="下一曲"
            disabled={controlLoading || !selectedDeviceLocation || !hasPlaylist}
            onClick={onNext}
          >
            <IconPack Comp={RightOne} size={26} color={iconColor} theme="filled" />
          </RemoteDpadButton>
          <RemoteDpadButton
            $area="down"
            $palette={palette}
            aria-label="快进"
            disabled={controlLoading || !selectedDeviceLocation}
            onClick={onSeekForward}
          >
            <IconPack Comp={GoEnd} size={28} color={iconColor} theme="filled" />
          </RemoteDpadButton>
        </RemoteDpad>
        <RemoteActionRow>
          <RemoteActionButton
            $palette={palette}
            aria-label="停止"
            disabled={controlLoading || !selectedDeviceLocation}
            onClick={onStop}
          >
            <IconPack Comp={Power} size={18} color={iconColor} theme="filled" />
            停止
          </RemoteActionButton>
        </RemoteActionRow>
      </RemotePad>
      <VolumePanel>
        <VolumeLabel $palette={palette}>音量 {typeof volume === 'number' ? volume : '-'}</VolumeLabel>
        <Slider
          disabled={!selectedDevice?.supportsVolume}
          min={0}
          max={100}
          value={draftVolume}
          onChange={(nextValue) => setDraftVolume(Number(nextValue))}
          onAfterChange={(nextValue) => handleVolumeCommit(Number(nextValue))}
        />
        {!selectedDevice?.supportsVolume ? <MutedText $palette={palette}>当前设备不支持音量控制</MutedText> : null}
      </VolumePanel>
      <PlaybackInfo $palette={palette}>
        {playlistStatus?.hasPlaylist ? (
          <MutedText $palette={palette}>
            播放列表 {playlistStatus.currentIndex + 1}/{playlistStatus.total} · {playlistStatus.currentItem?.mediaTitle ?? '未命名媒体'}
          </MutedText>
        ) : (
          <MutedText $palette={palette}>当前未读取到播放列表</MutedText>
        )}
      </PlaybackInfo>
    </RemoteShell>
  );
};
