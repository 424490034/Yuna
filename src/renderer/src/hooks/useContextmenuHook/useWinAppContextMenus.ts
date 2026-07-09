import { useCallback } from 'react';
import { ContextMenuActionType } from '.';
import { WinAppMenuActionType } from '../../consts/contextMenu/winApp';
import {
  useOpenDeskApp,
  useOpenDeskAppExplore,
} from '../../apis/contextMenu/desktopApp';
import { copyText } from '../../utils/copy';

type WinAppContextMenuProps = [
  {
    onWinAppContextMenuChange: (
      data: ContextMenuActionType
    ) => Promise<boolean>;
  }
];

type ActionFuncType = {
  params?: Record<string, string | number>;
  order?: string;
  title?: string;
};

export const useWinAppContextMenu = (): WinAppContextMenuProps => {
  const [, openDeskApp] = useOpenDeskApp();

  const [, openExplorer] = useOpenDeskAppExplore();

  const handleOpenDeskApp = useCallback(
    (data: ActionFuncType) => {
      if (data?.params?.path) {
        openDeskApp({
          data: {
            lnkPath: data.params.path as string,
          },
        });
      }
    },
    [openDeskApp]
  );

  const handleOpenDeskAppExplore = useCallback(
    (data: ActionFuncType) => {
      if (data?.params?.path) {
        openExplorer({
          data: {
            path: data.params.path as string,
          },
        });
      }
    },
    [openExplorer]
  );

  const handleCopyDeskAppPath = useCallback((data: ActionFuncType) => {
    if (data?.params?.path) {
      copyText(`${data.params.path}`);
    }
  }, []);

  const handleWinAppContextMenuChange = useCallback(
    async (data: ContextMenuActionType): Promise<boolean> => {
      const type = data.type as WinAppMenuActionType;

      const title = data.title;

      const typeFunc = {
        [WinAppMenuActionType.OpenWinApp]: handleOpenDeskApp,
        [WinAppMenuActionType.OpenWinAppExplorer]: handleOpenDeskAppExplore,
        [WinAppMenuActionType.CopyWinAppPath]: handleCopyDeskAppPath,
      };

      const func = typeFunc[type];

      if (func) {
        await func({
          params: data.params as Record<string, string | number>,
          title,
        });

        return true;
      }

      return false;
    },
    [handleCopyDeskAppPath, handleOpenDeskApp, handleOpenDeskAppExplore]
  );

  return [
    {
      onWinAppContextMenuChange: handleWinAppContextMenuChange,
    },
  ];
};
