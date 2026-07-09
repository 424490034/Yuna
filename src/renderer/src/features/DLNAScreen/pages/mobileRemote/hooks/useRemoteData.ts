import { useCallback, useMemo, useRef, useState } from 'react';
import {
  DLNADevice,
  DLNARemoteGetPlaybackStatusResponse,
  PlaylistStatusSnapshot,
  useDLNARemoteDiscoverDevices,
  useDLNARemoteGetDevices,
  useDLNARemoteGetPlaybackStatus,
  useDLNARemoteGetPlaylistStatus,
  useDLNARemoteGetVolume,
  useDLNARemoteGetConfig,
  useDLNARemoteQueryUploads,
} from '../../../../../apis/dlna';
import type { DLNARemoteUploadRecordClient } from '../../../../../../../main/utils/nodeServer/server/dlnaRemote/uploadUtils';
import type { RemoteConfig, RemoteDataActions, RemoteDataState, RemoteDrawerType, SharedFileItem, SharedFolderInfo, UploadState } from '../types';

/** 手机遥控器数据 Hook 返回 */
type UseRemoteDataResult = RemoteDataState & RemoteDataActions;

/** 手机遥控器数据 Hook */
export const useRemoteData = (): UseRemoteDataResult => {
  /** 当前选中设备 */
  const [selectedDeviceLocation, setSelectedDeviceLocation] = useState<string>();

  /** 设备列表 */
  const [deviceList, setDeviceList] = useState<DLNADevice[]>([]);

  /** 上传记录列表 */
  const [records, setRecords] = useState<DLNARemoteUploadRecordClient[]>([]);

  /** 播放状态 */
  const [playbackStatus, setPlaybackStatus] = useState<DLNARemoteGetPlaybackStatusResponse['transportInfo']>();

  /** 播放列表状态 */
  const [playlistStatus, setPlaylistStatus] = useState<PlaylistStatusSnapshot>();

  /** 当前音量 */
  const [volume, setVolume] = useState<number>();

  /** 上传进度 */
  const [uploadState, setUploadState] = useState<UploadState>({ percent: 0, uploading: false });

  /** 当前打开抽屉 */
  const [activeDrawer, setActiveDrawer] = useState<RemoteDrawerType>();

  /** 文件选择控件引用 */
  const fileInputRef = useRef<HTMLInputElement>(null);

  /** 远程配置 */
  const [remoteConfig, setRemoteConfigState] = useState<RemoteConfig>();

  /** 共享文件夹列表 */
  const [sharedFolders, setSharedFolders] = useState<SharedFolderInfo[]>([]);

  /** 共享文件夹文件列表 */
  const [sharedFiles, setSharedFiles] = useState<SharedFileItem[]>([]);

  /** 共享文件夹当前路径 */
  const [sharedCurrentPath, setSharedCurrentPath] = useState<string>('');

  /** 当前激活的共享文件夹 ID */
  const [activeSharedFolderId, setActiveSharedFolderId] = useState<number>();

  /** 共享文件夹加载状态 */
  const [sharedFolderLoading, setSharedFolderLoading] = useState<boolean>(false);

  /** 发现设备请求 */
  const [discoverState, discoverDevices] = useDLNARemoteDiscoverDevices();

  /** 查询设备请求 */
  const [getDevicesState, getDevices] = useDLNARemoteGetDevices();

  /** 查询播放状态请求 */
  const [, getPlaybackStatus] = useDLNARemoteGetPlaybackStatus();

  /** 查询播放列表请求 */
  const [, getPlaylistStatus] = useDLNARemoteGetPlaylistStatus();

  /** 查询音量请求 */
  const [, getVolume] = useDLNARemoteGetVolume();

  /** 查询上传记录请求 */
  const [queryUploadsState, queryUploads] = useDLNARemoteQueryUploads();

  /** 查询远程配置请求 */
  const [, getRemoteConfig] = useDLNARemoteGetConfig();

  /** 当前选中设备详情 */
  const selectedDevice = useMemo(
    () => deviceList.find((device) => device.location === selectedDeviceLocation),
    [deviceList, selectedDeviceLocation],
  );

  /** 设备是否加载中 */
  const deviceLoading = discoverState.loading || getDevicesState.loading;

  /** 刷新上传记录 */
  const refreshUploads = useCallback(
    async (token: string) => {
      const response = await queryUploads({ data: { accessToken: token } });
      setRecords(response.data.records);
    },
    [queryUploads],
  );

  /** 刷新设备列表 */
  const refreshDevices = useCallback(
    async (token: string, preferredDeviceLocation?: string) => {
      await discoverDevices({ data: { accessToken: token } });
      const response = await getDevices({ data: { accessToken: token } });
      const list = response.data ?? [];
      const nextSelected =
        preferredDeviceLocation && list.some((device) => device.location === preferredDeviceLocation)
          ? preferredDeviceLocation
          : list[0]?.location;

      setDeviceList(list);
      setSelectedDeviceLocation(nextSelected);
      return nextSelected;
    },
    [discoverDevices, getDevices],
  );

  /** 刷新播放状态 */
  const refreshPlayback = useCallback(
    async (token: string, deviceLocation?: string) => {
      if (!deviceLocation) {
        setPlaybackStatus(undefined);
        setPlaylistStatus(undefined);
        setVolume(undefined);
        return;
      }

      const [playbackResponse, playlistResponse, volumeResponse] = await Promise.allSettled([
        getPlaybackStatus({ data: { accessToken: token, deviceLocation } }),
        getPlaylistStatus({ data: { accessToken: token, deviceLocation } }),
        getVolume({ data: { accessToken: token, deviceLocation } }),
      ]);

      if (playbackResponse.status === 'fulfilled') {
        setPlaybackStatus(playbackResponse.value.data.transportInfo);
      }

      if (playlistResponse.status === 'fulfilled') {
        setPlaylistStatus(playlistResponse.value.data);
      }

      if (volumeResponse.status === 'fulfilled') {
        setVolume(volumeResponse.value.data);
      }
    },
    [getPlaybackStatus, getPlaylistStatus, getVolume],
  );

  /** 设置远程配置 */
  const setRemoteConfig = useCallback(
    (config: Partial<RemoteConfig>) => {
      setRemoteConfigState((prev) => (prev ? { ...prev, ...config } : { allowSystemOpen: false, ...config }));
    },
    [],
  );

  /** 刷新远程配置 */
  const refreshRemoteConfig = useCallback(
    async (token: string) => {
      const response = await getRemoteConfig({ data: { accessToken: token } });
      setRemoteConfig(response.data);
    },
    [getRemoteConfig, setRemoteConfig],
  );

  /** 清空遥控器业务数据 */
  const clearRemoteData = useCallback(() => {
    setDeviceList([]);
    setSelectedDeviceLocation(undefined);
    setRecords([]);
    setPlaybackStatus(undefined);
    setPlaylistStatus(undefined);
    setVolume(undefined);
    setRemoteConfigState(undefined);
    setSharedFolders([]);
    setSharedFiles([]);
    setSharedCurrentPath('');
    setActiveSharedFolderId(undefined);
    setSharedFolderLoading(false);
  }, []);

  return {
    selectedDeviceLocation,
    selectedDevice,
    deviceList,
    records,
    playbackStatus,
    playlistStatus,
    volume,
    uploadState,
    activeDrawer,
    fileInputRef,
    deviceLoading,
    queryUploadsLoading: queryUploadsState.loading,
    remoteConfig,
    sharedFolders,
    sharedFiles,
    sharedCurrentPath,
    activeSharedFolderId,
    sharedFolderLoading,
    setSelectedDeviceLocation,
    setActiveDrawer,
    setUploadState,
    setVolume,
    setRemoteConfig,
    refreshDevices,
    refreshUploads,
    refreshPlayback,
    refreshRemoteConfig,
    clearRemoteData,
    setSharedFolders,
    setSharedFiles,
    setSharedCurrentPath,
    setActiveSharedFolderId,
    setSharedFolderLoading,
  };
};
