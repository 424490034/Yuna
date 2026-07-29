import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DLNADevice,
  PlaylistStatusSnapshot,
  useDLNAGetPlaybackStatus,
  useDLNAGetPlaylistStatus,
  useDLNAGetVolume,
} from '../../../apis/dlna';
import { useFileScan } from '../../../apis/fileTools';
import { DLNADeviceSession, DLNAFavoriteDevice, DLNAPlaybackState, DLNAScreenMode } from '../types';
import { useDLNADevices } from './useDLNADevices';
import { useDLNACollections } from './useDLNACollections';
import { useDLNACast } from './useDLNACast';
import { useDLNAPlaybackControl } from './useDLNAPlaybackControl';

/* DLNA 会话管理 hook：组合子 hooks 并提供统一接口 */
export const useDLNASession = (): DLNADeviceSession & {
  collections: ReturnType<typeof useDLNACollections>['collections'];
  fileScanLoading: boolean;
  selectedDevicePath?: string;
  mediaPath?: string;
  onReloadDevices: () => Promise<void>;
  onSelectDevice: (device: DLNADevice) => void;
  onSelectFavoriteDevice: (device: DLNAFavoriteDevice) => Promise<void>;
  onRemoveFavoriteDevice: (deviceLocation: string) => void;
  onClearOfflineFavoriteDevices: () => void;
  onSelectCollection: (collectionId?: number) => void;
  onSelectMode: (mode: DLNAScreenMode) => void;
  onMediaPathChange: (pathValue?: string) => void;
  onCastCollection: () => Promise<void>;
  onCastSingle: (mediaPath: string) => Promise<void>;
  onPlaybackAction: (action: 'play' | 'pause' | 'stop' | 'seek_forward' | 'seek_backward') => Promise<void>;
  onNextTrack: () => Promise<void>;
  onPrevTrack: () => Promise<void>;
  onSetVolume: (volume: number) => Promise<void>;
  onRefreshSession: () => Promise<void>;
  onRefreshCollections: () => Promise<void>;
} => {
  /* 子 hooks（解构以提供稳定依赖引用） */
  const {
    deviceList,
    selectedDeviceLocation,
    selectedDevice,
    checkingFavoriteDeviceLocation,
    favoriteDevices,
    discoverLoading,
    refreshLoading,
    booted,
    selectDevice,
    selectFavoriteDevice,
    removeFavoriteDevice,
    upsertFavoriteDevice,
    clearOfflineFavoriteDevices,
    reloadDevices,
  } = useDLNADevices();
  const {
    collections,
    selectedCollectionId,
    selectedCollection,
    selectedCollectionVideos,
    collectionsLoading,
    selectCollection: selectCollectionAction,
    refreshCollections,
  } = useDLNACollections();
  const {
    mediaPath,
    castLoading,
    changeMediaPath,
    castSingle: castSingleAction,
    castCollection: castCollectionAction,
  } = useDLNACast();
  const {
    controlLoading,
    playbackAction: playbackActionCtrl,
    nextTrack: nextTrackCtrl,
    prevTrack: prevTrackCtrl,
    setSessionVolume: setSessionVolumeCtrl,
  } = useDLNAPlaybackControl();

  /* 会话级 API hooks */
  const [playbackState, getPlaybackStatus] = useDLNAGetPlaybackStatus();
  const [volumeState, getVolume] = useDLNAGetVolume();
  const [playlistStatusState, getPlaylistStatus] = useDLNAGetPlaylistStatus();

  /* 文件扫描状态 */
  const [fileScanState] = useFileScan();

  /* 会话级状态 */
  const [castMode, setCastMode] = useState<DLNAScreenMode>('collection');
  const [playbackStatus, setPlaybackStatus] = useState<DLNAPlaybackState>();
  const [volume, setVolumeValue] = useState<number>();
  const [playlistStatus, setPlaylistStatus] = useState<PlaylistStatusSnapshot>();

  /* 刷新会话函数引用（供 useEffect 安全调用） */
  const refreshSessionRef = useRef<() => Promise<void>>(undefined);

  /* 刷新设备会话：并行获取播放状态、音量、播放列表状态 */
  const refreshDeviceSession = useCallback(async (deviceLocation?: string, device?: DLNADevice) => {
    const targetLocation = deviceLocation ?? selectedDeviceLocation;
    const targetDevice = device ?? selectedDevice;

    if (!targetLocation) {
      setPlaybackStatus(undefined);
      setVolumeValue(undefined);
      setPlaylistStatus(undefined);
      return;
    }

    /* 并行刷新，单项失败不影响其他 */
    const safeGetPlayback = async () => {
      try {
        const response = await getPlaybackStatus({ data: { deviceLocation: targetLocation } });
        if (response?.data) {
          setPlaybackStatus(response.data);
        }
      } catch { /* 播放状态获取失败 */ }
    };

    const safeGetVolume = async () => {
      if (!targetDevice?.supportsVolume) {
        return;
      }
      try {
        const response = await getVolume({ data: { deviceLocation: targetLocation } });
        if (typeof response?.data === 'number') {
          setVolumeValue(response.data);
        }
      } catch { /* 音量获取失败 */ }
    };

    const safeGetPlaylist = async () => {
      try {
        const response = await getPlaylistStatus({ data: { deviceLocation: targetLocation } });
        if (response?.data) {
          setPlaylistStatus(response.data);
        }
      } catch { /* 播放列表状态获取失败 */ }
    };

    await Promise.all([safeGetPlayback(), safeGetVolume(), safeGetPlaylist()]);
  }, [getPlaybackStatus, getVolume, getPlaylistStatus, selectedDeviceLocation, selectedDevice]);

  /* 刷新会话 */
  const refreshSession = useCallback(async () => {
    await refreshDeviceSession();
  }, [refreshDeviceSession]);

  /* 同步刷新函数引用 */
  useEffect(() => {
    refreshSessionRef.current = refreshSession;
  }, [refreshSession]);

  /* 设备变更时自动刷新会话 */
  useEffect(() => {
    void refreshSessionRef.current?.();
  }, [selectedDeviceLocation]);

  /* 加载状态（useMemo 替代 useCallback + useEffect） */
  const loading = useMemo(() => ({
    booting: !booted && discoverLoading,
    discover: discoverLoading,
    refresh: refreshLoading,
    collections: collectionsLoading,
    cast: castLoading,
    control: controlLoading,
    session: playbackState.loading || volumeState.loading || playlistStatusState.loading,
    updateCollection: false,
  }), [
    booted, discoverLoading, refreshLoading,
    collectionsLoading, castLoading, controlLoading,
    playbackState.loading, volumeState.loading, playlistStatusState.loading,
  ]);

  /* 选择设备（包装：设置投送模式） */
  const handleSelectDevice = useCallback((device: DLNADevice) => {
    selectDevice(device);
    setCastMode('collection');
  }, [selectDevice]);

  /* 选择常用设备（包装：设置投送模式 + 刷新会话） */
  const handleSelectFavoriteDevice = useCallback(
    async (device: DLNAFavoriteDevice) => {
      const result = await selectFavoriteDevice(device);
      if (result) {
        setCastMode('collection');
        await refreshDeviceSession(result.location, result.device);
      }
    },
    [selectFavoriteDevice, refreshDeviceSession],
  );

  /* 选择视频集（包装：设置投送模式） */
  const handleSelectCollection = useCallback((collectionId?: number) => {
    selectCollectionAction(collectionId);
    setCastMode('collection');
  }, [selectCollectionAction]);

  /* 切换投送模式 */
  const handleSelectMode = useCallback((mode: DLNAScreenMode) => {
    setCastMode(mode);
  }, []);

  /* 投送单视频（桥接子hook） */
  const handleCastSingle = useCallback(
    async (mediaPathParam: string) => {
      await castSingleAction({
        mediaPath: mediaPathParam,
        deviceLocation: selectedDeviceLocation ?? '',
        device: selectedDevice,
        upsertFavoriteDevice,
        onRefreshSession: refreshSession,
      });
    },
    [castSingleAction, selectedDeviceLocation, selectedDevice, upsertFavoriteDevice, refreshSession],
  );

  /* 投送视频集（桥接子hook） */
  const handleCastCollection = useCallback(async () => {
    await castCollectionAction({
      deviceLocation: selectedDeviceLocation ?? '',
      device: selectedDevice,
      collectionVideos: selectedCollectionVideos,
      upsertFavoriteDevice,
      onRefreshSession: refreshSession,
    });
  }, [castCollectionAction, selectedDeviceLocation, selectedDevice, upsertFavoriteDevice, selectedCollectionVideos, refreshSession]);

  /* 播放动作（桥接子hook） */
  const handlePlaybackAction = useCallback(
    async (action: 'play' | 'pause' | 'stop' | 'seek_forward' | 'seek_backward') => {
      await playbackActionCtrl({
        action,
        deviceLocation: selectedDeviceLocation ?? '',
        onRefreshSession: refreshSession,
      });
    },
    [playbackActionCtrl, selectedDeviceLocation, refreshSession],
  );

  /* 下一曲（桥接子hook） */
  const handleNextTrack = useCallback(async () => {
    await nextTrackCtrl({
      deviceLocation: selectedDeviceLocation ?? '',
      onRefreshSession: refreshSession,
    });
  }, [nextTrackCtrl, selectedDeviceLocation, refreshSession]);

  /* 上一曲（桥接子hook） */
  const handlePrevTrack = useCallback(async () => {
    await prevTrackCtrl({
      deviceLocation: selectedDeviceLocation ?? '',
      onRefreshSession: refreshSession,
    });
  }, [prevTrackCtrl, selectedDeviceLocation, refreshSession]);

  /* 设置音量（桥接子hook） */
  const handleSetVolume = useCallback(
    async (targetVolume: number) => {
      await setSessionVolumeCtrl({
        deviceLocation: selectedDeviceLocation ?? '',
        volume: targetVolume,
        onVolumeApplied: setVolumeValue,
        onRefreshSession: refreshSession,
      });
    },
    [setSessionVolumeCtrl, selectedDeviceLocation, refreshSession],
  );

  return {
    deviceList,
    favoriteDevices,
    checkingFavoriteDeviceLocation,
    selectedDeviceLocation,
    selectedDevice,
    selectedCollectionId,
    selectedCollection,
    selectedCollectionVideos,
    castMode,
    playbackStatus,
    playlistStatus,
    volume,
    loading,
    collections,
    fileScanLoading: fileScanState.loading,
    selectedDevicePath: selectedDeviceLocation,
    mediaPath,
    onReloadDevices: reloadDevices,
    onSelectDevice: handleSelectDevice,
    onSelectFavoriteDevice: handleSelectFavoriteDevice,
    onRemoveFavoriteDevice: removeFavoriteDevice,
    onClearOfflineFavoriteDevices: clearOfflineFavoriteDevices,
    onSelectCollection: handleSelectCollection,
    onSelectMode: handleSelectMode,
    onMediaPathChange: changeMediaPath,
    onCastCollection: handleCastCollection,
    onCastSingle: handleCastSingle,
    onPlaybackAction: handlePlaybackAction,
    onNextTrack: handleNextTrack,
    onPrevTrack: handlePrevTrack,
    onSetVolume: handleSetVolume,
    onRefreshSession: refreshSession,
    onRefreshCollections: refreshCollections,
  };
};
