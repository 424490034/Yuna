import { useCallback, useMemo } from 'react';
import { useFileFolderVerify } from '../../../../../apis/fileTools';
import { useProjectOpenExplorer } from '../../../../../apis/basicsOrder';
import { useDesktopOpenFile } from '../../../../../apis/desktop';
import { DesktopImagesType, ImageTypes } from '../../../../../consts/images';
import { useDesktop } from '../providers';
import {
  DockInitMenuLogo,
  DockInitMenuNameDict,
  DockInitMenuNames,
  SystemDockType,
} from '../consts/dock';

type FileDrop = { file: File; path: string; name: string };

const imageTypes = DesktopImagesType;

export const useFileDropOpen = () => {
  const { openInternalApp } = useDesktop();
  const [, openExplorer] = useProjectOpenExplorer();

  const [, openFile] = useDesktopOpenFile();

  const [{ loading: verifyLoading }, fileFolderVerifyFetch] =
    useFileFolderVerify();

  const handleFileDropOpen = useCallback(
    async (files: FileDrop[]) => {
      const urls = files.map((e) =>
        window.electron?.utils.onQueryFilePath(e.file),
      );

      const isAllImages = urls.every((url) => {
        const ext = ('.' + (url ?? '').split('.').pop()?.toLowerCase()) as ImageTypes;
        return imageTypes.includes(ext);
      });

      if (isAllImages && urls.length > 0) {
        openInternalApp(
          {
            id: DockInitMenuNames.ImagePrewApp,
            app: {
              id: DockInitMenuNames.ImagePrewApp,
              name: DockInitMenuNameDict[DockInitMenuNames.ImagePrewApp],
              icon: DockInitMenuLogo[DockInitMenuNames.ImagePrewApp],
              isRunning: true,
              isMinimized: false,
              type: SystemDockType.YuanApp,
            },
            isPinned: false,
            order: 0,
            type: SystemDockType.YuanApp,
          },
          undefined,
          {
            urls,
          },
        );
        return;
      }

      // info 检测是文件还是文件夹
      for (const item of urls) {
        if (!item) continue;
        const folderRes = await fileFolderVerifyFetch({
          data: {
            folderPath: item,
            type: 'folder',
          },
        });

        if (folderRes.data.result) {
          openExplorer({
            data: {
              projectLocalPath: item,
            },
          });
          continue;
        }

        const fileRes = await fileFolderVerifyFetch({
          data: {
            folderPath: item,
            type: 'file',
          },
        });

        if (fileRes.data.result) {
          openFile({
            data: {
              path: item,
            },
          });
        }
      }
    },
    [fileFolderVerifyFetch, openExplorer, openFile, openInternalApp],
  );

  const loading = useMemo(() => verifyLoading, [verifyLoading]);

  return [
    {
      loading,
    },
    { onFileDropOpen: handleFileDropOpen },
  ] as const;
};
