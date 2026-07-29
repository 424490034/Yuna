import { ChangeEvent, RefObject, useCallback } from 'react';
import { message } from 'antd';
import { axiosInstance, getPublicApiBaseURL } from '../../../../../../setupAxios';
import { PublicNodeIPCServerUrl } from '../../../../../consts/request';
import type { UploadState } from '../types';
import { isRemoteSessionExpiredError } from '../utils/session';

/** 上传动作 Hook 参数 */
type UseRemoteUploadActionsParams = {
  ensureSessionFresh: () => Promise<string | undefined>;
  handleSessionInvalid: (prompt?: string) => void;
  fileInputRef: RefObject<HTMLInputElement | null>;
  setUploadState: (state: UploadState) => void;
  refreshUploads: (token: string) => Promise<void>;
};

/** 上传动作 Hook 返回 */
type UseRemoteUploadActionsResult = {
  handleSelectFile: () => Promise<void>;
  handleUploadFile: (event: ChangeEvent<HTMLInputElement>) => Promise<void>;
};

/** 手机文件上传动作 Hook */
export const useRemoteUploadActions = ({
  ensureSessionFresh,
  handleSessionInvalid,
  fileInputRef,
  setUploadState,
  refreshUploads,
}: UseRemoteUploadActionsParams): UseRemoteUploadActionsResult => {
  /** 选择上传文件 */
  const handleSelectFile = useCallback(async () => {
    const freshToken = await ensureSessionFresh();
    if (!freshToken) {
      return;
    }

    fileInputRef.current?.click();
  }, [ensureSessionFresh, fileInputRef]);

  /** 上传手机文件 */
  const handleUploadFile = useCallback(
    async (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      event.target.value = '';
      const freshToken = await ensureSessionFresh();

      if (!file || !freshToken) {
        return;
      }

      const formData = new FormData();
      formData.append('file', file);
      setUploadState({ percent: 0, fileName: file.name, uploading: true });

      try {
        await axiosInstance.post(`${getPublicApiBaseURL()}/public-api${PublicNodeIPCServerUrl.DLNARemoteUploadFile}`, formData, {
          headers: {
            'Content-Type': 'multipart/form-data',
            'x-dlna-remote-token': freshToken,
          },
          timeout: 0,
          onUploadProgress: (progressEvent) => {
            if (!progressEvent.total) {
              return;
            }

            setUploadState({
              percent: Math.round((progressEvent.loaded / progressEvent.total) * 100),
              fileName: file.name,
              uploading: true,
            });
          },
        });

        message.success('上传成功');
        await refreshUploads(freshToken);
      } catch (error) {
        if (isRemoteSessionExpiredError(error)) {
          handleSessionInvalid('会话已失效，请重新输入连接码');
          return;
        }

        message.error('上传失败');
      } finally {
        setUploadState({ percent: 0, uploading: false });
      }
    },
    [ensureSessionFresh, handleSessionInvalid, refreshUploads, setUploadState],
  );

  return {
    handleSelectFile,
    handleUploadFile,
  };
};
