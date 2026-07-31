import { useCallback } from 'react';
import { IpcMainKey } from '../../../../../../../../../consts/ipcRenderer';

type SavedRecordingFile = {
  filePath: string;
  fileName: string;
  fileSize: number;
};

type SaveRecordingFileResponse = {
  canceled?: boolean;
  message?: string;
  filePath?: string;
  fileName?: string;
  fileSize?: number;
};

export const useRecordingFile = () => {
  /* 将录音 blob 转码为 MP3 并弹出保存对话框 */
  const convertAndSaveBlobToFile = useCallback(
    async (blob: Blob, fileName: string): Promise<SavedRecordingFile | null> => {
      const fileData = await blob.arrayBuffer();
      const response = (await window.electron?.ipcRenderer.invokeMessage(
        IpcMainKey.RecordingFileConvertToMp3,
        [
          {
            fileName,
            fileData,
          },
        ],
      )) as SaveRecordingFileResponse;

      if (!response || response.canceled || !response.filePath) {
        return null;
      }

      return {
        filePath: response.filePath,
        fileName: response.fileName || fileName,
        fileSize: response.fileSize ?? blob.size,
      };
    },
    [],
  );

  return {
    convertAndSaveBlobToFile,
  };
};
