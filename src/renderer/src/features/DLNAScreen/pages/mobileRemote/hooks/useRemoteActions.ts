import { useCallback } from 'react';
import { message } from 'antd';
import {
  ControlPlaybackPayload,
  useDLNARemoteCastUpload,
  useDLNARemoteControlPlayback,
  useDLNARemoteDeleteUpload,
  useDLNARemoteOpenUploadFile,
  useDLNARemotePlaylistNext,
  useDLNARemotePlaylistPrev,
  useDLNARemoteSetVolume,
} from '../../../../../apis/dlna';
import type { DLNARemoteUploadRecordClient } from '../../../../../../../main/utils/nodeServer/server/dlnaRemote/uploadUtils';
import type {
  RemoteActionsParams,
  RemoteControlActions,
  RemoteDrawerType,
} from '../types';
import { useRemoteUploadActions } from './useRemoteUploadActions';
import { useRemoteSharedFolderActions } from './useRemoteSharedFolderActions';
import { isRemoteSessionExpiredError } from '../utils/session';

/** 播放动作对应的成功提示文案 */
const PLAYBACK_ACTION_SUCCESS_TEXT: Record<
  ControlPlaybackPayload['action'],
  string
> = {
  play: '已播放',
  pause: '已暂停',
  stop: '已停止',
  seek_forward: '已快进',
  seek_backward: '已快退',
};

/** 手机遥控器控制 Hook */
export const useRemoteActions = ({
  ensureSessionFresh,
  handleSessionInvalid,
  selectedDeviceLocation,
  fileInputRef,
  setSelectedDeviceLocation,
  setActiveDrawer,
  setUploadState,
  setVolume,
  refreshDevices,
  refreshUploads,
  refreshPlayback,
  refreshRemoteConfig,
  setSharedFolders,
  setSharedFiles,
  setSharedCurrentPath,
  setActiveSharedFolderId,
  setSharedFolderLoading,
  sharedCurrentPath,
  activeSharedFolderId,
}: RemoteActionsParams): RemoteControlActions => {
  /** 播放控制请求 */
  const [controlState, controlPlayback] = useDLNARemoteControlPlayback();

  /** 下一曲请求 */
  const [nextState, playlistNext] = useDLNARemotePlaylistNext();

  /** 上一曲请求 */
  const [prevState, playlistPrev] = useDLNARemotePlaylistPrev();

  /** 音量调整请求 */
  const [volumeState, adjustVolume] = useDLNARemoteSetVolume();

  /** 删除上传记录请求 */
  const [deleteUploadState, deleteUpload] = useDLNARemoteDeleteUpload();

  /** 投屏上传记录请求 */
  const [castUploadState, castUpload] = useDLNARemoteCastUpload();

  /** 系统打开文件请求 */
  const [openUploadFileState, openUploadFile] = useDLNARemoteOpenUploadFile();

  /** 控制是否加载中 */
  const controlLoading =
    controlState.loading ||
    nextState.loading ||
    prevState.loading ||
    volumeState.loading;

  /** 上传动作 */
  const uploadActions = useRemoteUploadActions({
    ensureSessionFresh,
    handleSessionInvalid,
    fileInputRef,
    setUploadState,
    refreshUploads,
  });

  /** 共享文件夹操作 */
  const sharedFolderActionSet = useRemoteSharedFolderActions({
    ensureSessionFresh,
    handleSessionInvalid,
    selectedDeviceLocation,
    setActiveDrawer,
    setActiveSharedFolderId,
    setSharedFolders,
    setSharedFiles,
    setSharedCurrentPath,
    setSharedFolderLoading,
    refreshPlayback,
    sharedCurrentPath,
    activeSharedFolderId,
  });

  /** 切换设备 */
  const handleSelectDevice = useCallback(
    async (deviceLocation: string) => {
      const freshToken = await ensureSessionFresh();
      if (!freshToken) {
        return;
      }

      try {
        setSelectedDeviceLocation(deviceLocation);
        await refreshPlayback(freshToken, deviceLocation);
        setActiveDrawer(undefined);
        message.success('已切换设备');
      } catch (error) {
        if (isRemoteSessionExpiredError(error)) {
          handleSessionInvalid('会话已失效，请重新输入连接码');
          return;
        }

        message.error('切换设备失败');
      }
    },
    [
      ensureSessionFresh,
      handleSessionInvalid,
      refreshPlayback,
      setActiveDrawer,
      setSelectedDeviceLocation,
    ],
  );

  /** 打开功能抽屉 */
  const handleOpenDrawer = useCallback(
    async (drawerType: RemoteDrawerType) => {
      setActiveDrawer(drawerType);
      const freshToken = await ensureSessionFresh();
      if (!freshToken) {
        return;
      }

      if (drawerType === 'device') {
        await refreshDevices(freshToken, selectedDeviceLocation);
      }

      if (drawerType === 'records') {
        await Promise.all([refreshUploads(freshToken), refreshRemoteConfig(freshToken)]);
      }

      if (drawerType === 'sharedFolder') {
        await Promise.all([refreshRemoteConfig(freshToken), sharedFolderActionSet.fetchAndOpenSharedFolder(freshToken)]);
      }
    },
    [
      ensureSessionFresh,
      refreshDevices,
      refreshUploads,
      refreshRemoteConfig,
      selectedDeviceLocation,
      setActiveDrawer,
      sharedFolderActionSet,
    ],
  );

  /** 关闭功能抽屉 */
  const handleCloseDrawer = useCallback(() => {
    setActiveDrawer(undefined);
  }, [setActiveDrawer]);

  /** 投屏上传记录 */
  const handleCastRecord = useCallback(
    async (record: DLNARemoteUploadRecordClient) => {
      const freshToken = await ensureSessionFresh();
      if (!freshToken || !selectedDeviceLocation) {
        message.warning('请先连接并选择设备');
        return;
      }

      try {
        await castUpload({
          data: {
            accessToken: freshToken,
            recordId: record.id,
            deviceLocation: selectedDeviceLocation,
          },
        });
        message.success('已发送投屏指令');
        await Promise.all([
          refreshUploads(freshToken),
          refreshPlayback(freshToken, selectedDeviceLocation),
        ]);
      } catch (error) {
        if (isRemoteSessionExpiredError(error)) {
          handleSessionInvalid('会话已失效，请重新输入连接码');
          return;
        }

        message.error('投屏失败');
      }
    },
    [
      castUpload,
      ensureSessionFresh,
      handleSessionInvalid,
      refreshPlayback,
      refreshUploads,
      selectedDeviceLocation,
    ],
  );

  /** 删除上传记录 */
  const handleDeleteRecord = useCallback(
    async (record: DLNARemoteUploadRecordClient) => {
      const freshToken = await ensureSessionFresh();
      if (!freshToken) {
        return;
      }

      try {
        await deleteUpload({
          data: { accessToken: freshToken, recordId: record.id },
        });
        message.success('已删除记录');
        await refreshUploads(freshToken);
      } catch (error) {
        if (isRemoteSessionExpiredError(error)) {
          handleSessionInvalid('会话已失效，请重新输入连接码');
          return;
        }

        message.error('删除失败');
      }
    },
    [deleteUpload, ensureSessionFresh, handleSessionInvalid, refreshUploads],
  );

  /** 系统打开上传文件 */
  const handleOpenFile = useCallback(
    async (record: DLNARemoteUploadRecordClient) => {
      const freshToken = await ensureSessionFresh();
      if (!freshToken) {
        return;
      }

      try {
        await openUploadFile({
          data: { accessToken: freshToken, recordId: record.id },
        });
        message.success('已发送系统打开指令');
      } catch (error) {
        if (isRemoteSessionExpiredError(error)) {
          handleSessionInvalid('会话已失效，请重新输入连接码');
          return;
        }

        message.error('系统打开失败');
      }
    },
    [ensureSessionFresh, handleSessionInvalid, openUploadFile],
  );

  /** 执行播放动作 */
  const handlePlaybackAction = useCallback(
    async (action: ControlPlaybackPayload['action']) => {
      const freshToken = await ensureSessionFresh();
      if (!freshToken || !selectedDeviceLocation) {
        message.warning('请先连接并选择设备');
        return;
      }

      try {
        await controlPlayback({
          data: {
            accessToken: freshToken,
            deviceLocation: selectedDeviceLocation,
            action,
          },
        });
        message.success(PLAYBACK_ACTION_SUCCESS_TEXT[action]);
        await refreshPlayback(freshToken, selectedDeviceLocation);
      } catch (error) {
        if (isRemoteSessionExpiredError(error)) {
          handleSessionInvalid('会话已失效，请重新输入连接码');
          return;
        }

        message.error('播放控制失败');
      }
    },
    [
      controlPlayback,
      ensureSessionFresh,
      handleSessionInvalid,
      refreshPlayback,
      selectedDeviceLocation,
    ],
  );

  /** 快退 */
  const handleSeekBackward = useCallback(async () => {
    await handlePlaybackAction('seek_backward');
  }, [handlePlaybackAction]);

  /** 播放 */
  const handlePlay = useCallback(async () => {
    await handlePlaybackAction('play');
  }, [handlePlaybackAction]);

  /** 暂停 */
  const handlePause = useCallback(async () => {
    await handlePlaybackAction('pause');
  }, [handlePlaybackAction]);

  /** 快进 */
  const handleSeekForward = useCallback(async () => {
    await handlePlaybackAction('seek_forward');
  }, [handlePlaybackAction]);

  /** 停止 */
  const handleStop = useCallback(async () => {
    await handlePlaybackAction('stop');
  }, [handlePlaybackAction]);

  /** 下一曲 */
  const handleNext = useCallback(async () => {
    const freshToken = await ensureSessionFresh();
    if (!freshToken || !selectedDeviceLocation) {
      return;
    }

    try {
      await playlistNext({
        data: {
          accessToken: freshToken,
          deviceLocation: selectedDeviceLocation,
        },
      });
      message.success('已切换下一曲');
      await refreshPlayback(freshToken, selectedDeviceLocation);
    } catch (error) {
      if (isRemoteSessionExpiredError(error)) {
        handleSessionInvalid('会话已失效，请重新输入连接码');
        return;
      }

      message.error('下一曲失败');
    }
  }, [
    ensureSessionFresh,
    handleSessionInvalid,
    playlistNext,
    refreshPlayback,
    selectedDeviceLocation,
  ]);

  /** 上一曲 */
  const handlePrev = useCallback(async () => {
    const freshToken = await ensureSessionFresh();
    if (!freshToken || !selectedDeviceLocation) {
      return;
    }

    try {
      await playlistPrev({
        data: {
          accessToken: freshToken,
          deviceLocation: selectedDeviceLocation,
        },
      });
      message.success('已切换上一曲');
      await refreshPlayback(freshToken, selectedDeviceLocation);
    } catch (error) {
      if (isRemoteSessionExpiredError(error)) {
        handleSessionInvalid('会话已失效，请重新输入连接码');
        return;
      }

      message.error('上一曲失败');
    }
  }, [
    ensureSessionFresh,
    handleSessionInvalid,
    playlistPrev,
    refreshPlayback,
    selectedDeviceLocation,
  ]);

  /** 设置音量 */
  const handleVolumeChange = useCallback(
    async (nextVolume: number) => {
      const freshToken = await ensureSessionFresh();
      if (!freshToken || !selectedDeviceLocation) {
        return;
      }

      try {
        await adjustVolume({
          data: {
            accessToken: freshToken,
            deviceLocation: selectedDeviceLocation,
            volume: nextVolume,
          },
        });
        message.success(`音量已调整为 ${nextVolume}`);
        setVolume(nextVolume);
        await refreshPlayback(freshToken, selectedDeviceLocation);
      } catch (error) {
        if (isRemoteSessionExpiredError(error)) {
          handleSessionInvalid('会话已失效，请重新输入连接码');
          return;
        }

        message.error('调整音量失败');
      }
    },
    [
      adjustVolume,
      ensureSessionFresh,
      handleSessionInvalid,
      refreshPlayback,
      selectedDeviceLocation,
      setVolume,
    ],
  );

  return {
    controlLoading,
    deleteUploadLoading: deleteUploadState.loading,
    castUploadLoading: castUploadState.loading,
    openFileLoading: openUploadFileState.loading,
    castSharedFileLoading: sharedFolderActionSet.castSharedFileLoading,
    handleOpenDrawer,
    handleCloseDrawer,
    handleSelectDevice,
    handleSelectFile: uploadActions.handleSelectFile,
    handleUploadFile: uploadActions.handleUploadFile,
    handleCastRecord,
    handleDeleteRecord,
    handleOpenFile,
    handleSeekBackward,
    handlePlay,
    handlePause,
    handleSeekForward,
    handleStop,
    handleNext,
    handlePrev,
    handleVolumeChange,
    handleOpenSharedFolder: sharedFolderActionSet.handleOpenSharedFolder,
    handleCastSharedFile: sharedFolderActionSet.handleCastSharedFile,
    handleOpenSharedFilePreview: sharedFolderActionSet.handleOpenSharedFilePreview,
    handleDownloadSharedFile: sharedFolderActionSet.handleDownloadSharedFile,
    handleOpenSharedFile: sharedFolderActionSet.handleOpenSharedFile,
    handleCastSharedFolderPlaylist: sharedFolderActionSet.handleCastSharedFolderPlaylist,
    handleEnterSharedSubPath: sharedFolderActionSet.handleEnterSharedSubPath,
    handleSwitchSharedFolder: sharedFolderActionSet.handleSwitchSharedFolder,
    handleSharedBreadcrumbClick: sharedFolderActionSet.handleSharedBreadcrumbClick,
    handleSearchSharedFiles: sharedFolderActionSet.handleSearchSharedFiles,
  };
};
