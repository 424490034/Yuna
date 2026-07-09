import { useCallback } from 'react';
import { ContextMenuActionType } from '.';
import { DesktopMenuActionType } from '../../consts/contextMenu/desk';
import {
  lastWallpaperRequest,
  nextWallpaperRequest,
  wallpaperOpenOrCloseRequest,
} from '../../apis/contextMenu/wallpaperControl';

export const useDesktopContextMenu = () => {
  const handleOpenOrCloseWallpaper = useCallback(async () => {
    await wallpaperOpenOrCloseRequest();
  }, []);

  const handleLastWallpaper = useCallback(async () => {
    await lastWallpaperRequest();
  }, []);

  const handleNextWallpaper = useCallback(async () => {
    await nextWallpaperRequest();
  }, []);

  const handleDesktopContextMenuChange = useCallback(
    async (data: ContextMenuActionType): Promise<boolean> => {
      const type = (data.type || data.payload) as DesktopMenuActionType;

      const typeFunc = {
        [DesktopMenuActionType.WallpaperLastVideo]: handleLastWallpaper,
        [DesktopMenuActionType.WallpaperNextVideo]: handleNextWallpaper,
        [DesktopMenuActionType.WallpaperOpenOrClose]:
          handleOpenOrCloseWallpaper,
      };

      const func = typeFunc[type];

      if (func) {
        await func();

        return true;
      }

      return false;
    },
    [handleLastWallpaper, handleNextWallpaper, handleOpenOrCloseWallpaper]
  );

  return [
    {
      onDesktopContextMenuChange: handleDesktopContextMenuChange,
    },
  ];
};
