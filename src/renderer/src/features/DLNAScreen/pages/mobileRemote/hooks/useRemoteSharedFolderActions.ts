import { useCallback } from 'react';
import { message } from 'antd';
import { useDLNARemoteSharedFileCast, useDLNARemoteSharedFileOpen, useDLNARemoteSharedFolderCastPlaylist } from '../../../../../apis/dlna';
import type { SharedFileItem } from '../types';
import { useRemoteSharedFolder } from './useRemoteSharedFolder';
import { isRemoteSessionExpiredError } from '../utils/session';

/** useRemoteSharedFolderActions 参数 */
type UseRemoteSharedFolderActionsParams = {
  ensureSessionFresh: () => Promise<string | undefined>;
  handleSessionInvalid: (prompt?: string) => void;
  selectedDeviceLocation?: string;
  setActiveDrawer: (drawerType?: import('../types').RemoteDrawerType) => void;
  setActiveSharedFolderId: (id?: number) => void;
  setSharedFolders: (folders: import('../types').SharedFolderInfo[]) => void;
  setSharedFiles: (files: SharedFileItem[]) => void;
  setSharedCurrentPath: (path: string) => void;
  setSharedFolderLoading: (loading: boolean) => void;
  refreshPlayback: (token: string, deviceLocation?: string) => Promise<void>;
  sharedCurrentPath: string;
  activeSharedFolderId?: number;
};

/** useRemoteSharedFolderActions 返回 */
type UseRemoteSharedFolderActionsResult = {
  sharedFolderActions: ReturnType<typeof useRemoteSharedFolder>;
  castSharedFileLoading: boolean;
  handleOpenSharedFolder: () => Promise<void>;
  handleCastSharedFile: (file: SharedFileItem) => Promise<void>;
  handleOpenSharedFilePreview: (file: SharedFileItem) => void;
  handleDownloadSharedFile: (file: SharedFileItem) => void;
  handleOpenSharedFile: (file: SharedFileItem) => Promise<void>;
  handleCastSharedFolderPlaylist: (folder: SharedFileItem) => Promise<void>;
  handleEnterSharedSubPath: (subPath: string) => Promise<void>;
  handleSwitchSharedFolder: (folderId: number) => Promise<void>;
  handleSharedBreadcrumbClick: (index: number) => Promise<void>;
  handleSearchSharedFiles: (keyword: string) => Promise<void>;
  fetchAndOpenSharedFolder: (freshToken: string) => Promise<void>;
};

/** 手机遥控器共享文件夹操作 Hook */
export const useRemoteSharedFolderActions = ({
  ensureSessionFresh,
  handleSessionInvalid,
  selectedDeviceLocation,
  setActiveSharedFolderId,
  setSharedFolders,
  setSharedFiles,
  setSharedCurrentPath,
  setSharedFolderLoading,
  refreshPlayback,
  sharedCurrentPath,
  activeSharedFolderId,
}: UseRemoteSharedFolderActionsParams): UseRemoteSharedFolderActionsResult => {
  /** 共享文件夹数据操作 */
  const sharedFolderActions = useRemoteSharedFolder({
    ensureSessionFresh,
    handleSessionInvalid,
    setSharedFolders,
    setSharedFiles,
    setSharedCurrentPath,
    setSharedFolderLoading,
  });

  /** 投屏共享文件请求 */
  const [castSharedFileState, castSharedFileRequest] = useDLNARemoteSharedFileCast();

  /** 系统打开共享文件请求 */
  const [, openSharedFileRequest] = useDLNARemoteSharedFileOpen();

  /** 共享文件夹播放列表投屏请求 */
  const [, castSharedFolderPlaylistRequest] = useDLNARemoteSharedFolderCastPlaylist();

  /** 打开共享文件夹并加载初始数据 */
  const fetchAndOpenSharedFolder = useCallback(
    async (freshToken: string) => {
      const folders = await sharedFolderActions.fetchSharedFolders();
      if (folders.length > 0) {
        const firstFolderId = folders[0].id;
        setActiveSharedFolderId(firstFolderId);
        await sharedFolderActions.fetchSharedFiles({
          accessToken: freshToken,
          shareFolderId: firstFolderId,
        });
      }
    },
    [sharedFolderActions, setActiveSharedFolderId],
  );

  /** 打开共享文件夹 */
  const handleOpenSharedFolder = useCallback(async () => {
    const freshToken = await ensureSessionFresh();
    if (!freshToken) {
      return;
    }

    await fetchAndOpenSharedFolder(freshToken);
  }, [ensureSessionFresh, fetchAndOpenSharedFolder]);

  /** 投屏共享文件 */
  const handleCastSharedFile = useCallback(
    async (file: SharedFileItem) => {
      const freshToken = await ensureSessionFresh();
      if (!freshToken || !selectedDeviceLocation) {
        message.warning('请先连接并选择设备');
        return;
      }

      if (!activeSharedFolderId) {
        message.warning('请先选择共享文件夹');
        return;
      }

      try {
        await castSharedFileRequest({
          data: {
            accessToken: freshToken,
            shareFolderId: activeSharedFolderId,
            path: file.path,
            deviceLocation: selectedDeviceLocation,
          },
        });
        message.success('已发送投屏指令');
      } catch (error) {
        if (isRemoteSessionExpiredError(error)) {
          handleSessionInvalid('会话已失效，请重新输入连接码');
          return;
        }

        message.error('投屏共享文件失败');
      }
    },
    [activeSharedFolderId, castSharedFileRequest, ensureSessionFresh, handleSessionInvalid, selectedDeviceLocation],
  );

  /** 预览共享文件 */
  const handleOpenSharedFilePreview = useCallback((file: SharedFileItem) => {
    window.open(file.downloadUrl, '_blank', 'noopener,noreferrer');
  }, []);

  /** 下载共享文件 */
  const handleDownloadSharedFile = useCallback((file: SharedFileItem) => {
    const link = document.createElement('a');
    link.href = file.downloadUrl;
    link.download = file.name;
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }, []);

  /** 系统打开共享文件 */
  const handleOpenSharedFile = useCallback(
    async (file: SharedFileItem) => {
      const freshToken = await ensureSessionFresh();
      if (!freshToken) {
        return;
      }

      if (!activeSharedFolderId) {
        message.warning('请先选择共享文件夹');
        return;
      }

      try {
        await openSharedFileRequest({
          data: {
            accessToken: freshToken,
            shareFolderId: activeSharedFolderId,
            path: file.path,
          },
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
    [activeSharedFolderId, ensureSessionFresh, handleSessionInvalid, openSharedFileRequest],
  );

  /** 投屏共享文件夹播放列表 */
  const handleCastSharedFolderPlaylist = useCallback(
    async (folder: SharedFileItem) => {
      const freshToken = await ensureSessionFresh();
      if (!freshToken || !selectedDeviceLocation) {
        message.warning('请先连接并选择设备');
        return;
      }

      if (!activeSharedFolderId) {
        message.warning('请先选择共享文件夹');
        return;
      }

      try {
        const response = await castSharedFolderPlaylistRequest({
          data: {
            accessToken: freshToken,
            shareFolderId: activeSharedFolderId,
            path: folder.path,
            deviceLocation: selectedDeviceLocation,
          },
        });
        message.success(`已投屏 ${response.data.total} 个音视频文件`);
        await refreshPlayback(freshToken, selectedDeviceLocation);
      } catch (error) {
        if (isRemoteSessionExpiredError(error)) {
          handleSessionInvalid('会话已失效，请重新输入连接码');
          return;
        }

        message.error('文件夹播放列表投屏失败');
      }
    },
    [activeSharedFolderId, castSharedFolderPlaylistRequest, ensureSessionFresh, handleSessionInvalid, refreshPlayback, selectedDeviceLocation],
  );

  /** 进入共享子目录 */
  const handleEnterSharedSubPath = useCallback(
    async (subPath: string) => {
      if (!activeSharedFolderId) {
        return;
      }

      await sharedFolderActions.enterSubPath({
        accessToken: '',
        shareFolderId: activeSharedFolderId,
        subPath,
      });
    },
    [activeSharedFolderId, sharedFolderActions],
  );

  /** 切换共享文件夹 */
  const handleSwitchSharedFolder = useCallback(
    async (folderId: number) => {
      const freshToken = await ensureSessionFresh();
      if (!freshToken) {
        return;
      }

      setActiveSharedFolderId(folderId);
      await sharedFolderActions.fetchSharedFiles({
        accessToken: freshToken,
        shareFolderId: folderId,
      });
    },
    [ensureSessionFresh, setActiveSharedFolderId, sharedFolderActions],
  );

  /** 搜索共享文件 */
  const handleSearchSharedFiles = useCallback(
    async (keyword: string) => {
      if (!activeSharedFolderId) {
        return;
      }

      const freshToken = await ensureSessionFresh();
      if (!freshToken) {
        return;
      }

      await sharedFolderActions.fetchSharedFiles({
        accessToken: freshToken,
        shareFolderId: activeSharedFolderId,
        subPath: sharedCurrentPath || undefined,
        keyword: keyword.trim() || undefined,
      });
    },
    [activeSharedFolderId, ensureSessionFresh, sharedCurrentPath, sharedFolderActions],
  );

  /** 面包屑点击导航 */
  const handleSharedBreadcrumbClick = useCallback(
    async (index: number) => {
      if (!activeSharedFolderId) {
        return;
      }

      const freshToken = await ensureSessionFresh();
      if (!freshToken) {
        return;
      }

      if (index < 0) {
        await sharedFolderActions.fetchSharedFiles({
          accessToken: freshToken,
          shareFolderId: activeSharedFolderId,
        });
        return;
      }

      const segments = sharedCurrentPath.split('/').filter(Boolean);
      const targetSegments = segments.slice(0, index + 1);
      const targetPath = targetSegments.join('/');

      await sharedFolderActions.fetchSharedFiles({
        accessToken: freshToken,
        shareFolderId: activeSharedFolderId,
        subPath: targetPath,
      });
    },
    [activeSharedFolderId, ensureSessionFresh, sharedCurrentPath, sharedFolderActions],
  );

  return {
    sharedFolderActions,
    castSharedFileLoading: castSharedFileState.loading,
    handleOpenSharedFolder,
    handleCastSharedFile,
    handleOpenSharedFilePreview,
    handleDownloadSharedFile,
    handleOpenSharedFile,
    handleCastSharedFolderPlaylist,
    handleEnterSharedSubPath,
    handleSwitchSharedFolder,
    handleSharedBreadcrumbClick,
    handleSearchSharedFiles,
    fetchAndOpenSharedFolder,
  };
};
