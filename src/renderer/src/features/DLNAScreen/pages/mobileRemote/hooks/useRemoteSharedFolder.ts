import { useCallback } from 'react';
import { message } from 'antd';
import { axiosInstance, getPublicApiBaseURL } from '../../../../../../setupAxios';
import { PublicNodeIPCServerUrl } from '../../../../../consts/request';
import { useDLNARemoteSharedFileList } from '../../../../../apis/dlna';
import type { SharedFileItem, SharedFolderInfo } from '../types';
import { isRemoteSessionExpiredError } from '../utils/session';

/** 共享文件夹运行列表响应 */
type RunningListResponse = {
  list: Array<{
    id: number;
    name: string;
    sharePath: string;
    routePrefix: string;
  }>;
  total: number;
};

/** useRemoteSharedFolder 参数 */
type UseRemoteSharedFolderParams = {
  ensureSessionFresh: () => Promise<string | undefined>;
  handleSessionInvalid: (prompt?: string) => void;
  setSharedFolders: (folders: SharedFolderInfo[]) => void;
  setSharedFiles: (files: SharedFileItem[]) => void;
  setSharedCurrentPath: (path: string) => void;
  setSharedFolderLoading: (loading: boolean) => void;
};

/** useRemoteSharedFolder 返回 */
type UseRemoteSharedFolderResult = {
  fetchSharedFolders: () => Promise<SharedFolderInfo[]>;
  fetchSharedFiles: (params: { accessToken: string; shareFolderId: number; subPath?: string; keyword?: string }) => Promise<void>;
  enterSubPath: (params: { accessToken: string; shareFolderId: number; subPath: string }) => Promise<void>;
  resetToRoot: () => void;
};

/** 手机遥控器共享文件夹数据 Hook */
export const useRemoteSharedFolder = ({
  ensureSessionFresh,
  handleSessionInvalid,
  setSharedFolders,
  setSharedFiles,
  setSharedCurrentPath,
  setSharedFolderLoading,
}: UseRemoteSharedFolderParams): UseRemoteSharedFolderResult => {
  /** 获取共享文件夹文件列表请求 */
  const [, sharedFileListRequest] = useDLNARemoteSharedFileList();

  /** 获取运行中的共享文件夹列表 */
  const fetchSharedFolders = useCallback(async (): Promise<SharedFolderInfo[]> => {
    try {
      const response = await axiosInstance.get<RunningListResponse>(
        `${getPublicApiBaseURL()}/public-api${PublicNodeIPCServerUrl.ShareFolderRunningList}`,
      );
      const folders: SharedFolderInfo[] = response.data.list.map((item) => ({
        id: item.id,
        name: item.name,
        sharePath: item.sharePath,
        routePrefix: item.routePrefix,
      }));
      setSharedFolders(folders);
      return folders;
    } catch {
      message.error('获取共享文件夹列表失败');
      return [];
    }
  }, [setSharedFolders]);

  /** 获取指定共享文件夹的文件列表 */
  const fetchSharedFiles = useCallback(
    async (params: { accessToken: string; shareFolderId: number; subPath?: string; keyword?: string }) => {
      setSharedFolderLoading(true);
      try {
        const response = await sharedFileListRequest({
          data: {
            accessToken: params.accessToken,
            shareFolderId: params.shareFolderId,
            subPath: params.subPath,
            keyword: params.keyword,
          },
        });
        setSharedFiles(response.data.files);
        setSharedCurrentPath(response.data.currentPath);
      } catch (error) {
        if (isRemoteSessionExpiredError(error)) {
          handleSessionInvalid('会话已失效，请重新输入连接码');
          return;
        }
        message.error('获取文件列表失败');
      } finally {
        setSharedFolderLoading(false);
      }
    },
    [sharedFileListRequest, setSharedFiles, setSharedCurrentPath, setSharedFolderLoading, handleSessionInvalid],
  );

  /** 进入子目录 */
  const enterSubPath = useCallback(
    async (params: { accessToken: string; shareFolderId: number; subPath: string }) => {
      const freshToken = await ensureSessionFresh();
      if (!freshToken) {
        return;
      }

      await fetchSharedFiles({
        accessToken: freshToken,
        shareFolderId: params.shareFolderId,
        subPath: params.subPath,
      });
    },
    [ensureSessionFresh, fetchSharedFiles],
  );

  /** 切换 Tab 时重置到根目录 */
  const resetToRoot = useCallback(() => {
    setSharedFiles([]);
    setSharedCurrentPath('');
  }, [setSharedFiles, setSharedCurrentPath]);

  return {
    fetchSharedFolders,
    fetchSharedFiles,
    enterSubPath,
    resetToRoot,
  };
};
