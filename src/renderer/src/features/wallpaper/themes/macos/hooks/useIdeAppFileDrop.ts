import { useCallback } from 'react';
import { message } from 'antd';
import { useFileFolderVerify } from '../../../../../apis/fileTools';

/** Yuna IDE Dock 图标文件拖放处理：文件夹直接作为项目，文件取所在文件夹 */
export const useIdeAppFileDrop = () => {
  const [, fileFolderVerifyFetch] = useFileFolderVerify();

  // info 拖放打开 IDE：多文件提示不支持，单个文件夹/文件解析项目路径后打开窗口
  const handleIdeFileDrop = useCallback(
    async (files: File[]) => {
      if (files.length > 1) {
        message.warning('一次只能拖入一个文件夹或文件');
        return;
      }

      const filePath = window.electron?.utils.onQueryFilePath(files[0]);
      if (!filePath) return;

      // info 优先按文件夹校验，命中则直接作为项目根打开
      const folderRes = await fileFolderVerifyFetch({
        data: {
          folderPath: filePath,
          type: 'folder',
        },
      });

      if (folderRes.data.result) {
        void window.electron?.ide.openWindow({ projectPath: filePath });
        return;
      }

      // info 文件则取所在文件夹作为项目根
      const fileRes = await fileFolderVerifyFetch({
        data: {
          folderPath: filePath,
          type: 'file',
        },
      });

      if (!fileRes.data.result) return;

      const sepIndex = Math.max(
        filePath.lastIndexOf('\\'),
        filePath.lastIndexOf('/'),
      );
      if (sepIndex <= 0) return;

      const parentPath = filePath.slice(0, sepIndex);
      // info 盘根文件（如 C:\a.txt）父目录补全为带根分隔符的盘符路径
      const projectPath = parentPath.endsWith(':')
        ? `${parentPath}\\`
        : parentPath;

      void window.electron?.ide.openWindow({ projectPath });
    },
    [fileFolderVerifyFetch],
  );

  return {
    onIdeFileDrop: handleIdeFileDrop,
  } as const;
};
