import { useEffect } from 'react';
import { IpcMainKey } from '../../../../../../../main/consts';
import { DefaultWallpaperAttachConfig } from '../../../../../../../main/utils/nodeServer/types/desktopWallpaper/wallpaperAttachConfig';
import { useWallpaperAttachConfigQuery } from '../../../../videoDesktop/apis/attachConfig';

// info 读取音频可视化主题色配置并监听变更实时刷新
export const useVisualizationThemeColor = () => {
  const [{ data: attachConfig }, fetchAttachConfig] =
    useWallpaperAttachConfigQuery();

  // info 附加配置保存后重新拉取最新主题色
  useEffect(() => {
    const unsubscribe = window.electron?.ipcRenderer.on(
      IpcMainKey.WallpaperAttachConfigChanged,
      () => {
        fetchAttachConfig();
      },
    );
    return () => {
      unsubscribe?.();
    };
  }, [fetchAttachConfig]);

  return (
    attachConfig?.visualizationThemeColor ||
    DefaultWallpaperAttachConfig.visualizationThemeColor
  );
};
