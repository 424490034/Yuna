import { useEffect } from 'react';
import { IpcMainKey } from '../../../../../../../main/consts';
import {
  DefaultWallpaperAttachConfig,
  DEFAULT_VISUALIZATION_GRADIENT_COLOR,
} from '../../../../../../../main/utils/nodeServer/types/desktopWallpaper/wallpaperAttachConfig';
import { useWallpaperAttachConfigQuery } from '../../../../videoDesktop/apis/attachConfig';

// info 音频可视化主题配置
export type VisualizationTheme = {
  themeColor: string;
  gradientEnabled: boolean;
  gradientColor: string;
};

// info 读取音频可视化主题配置并监听变更实时刷新
export const useVisualizationTheme = (): VisualizationTheme => {
  const [{ data: attachConfig }, fetchAttachConfig] =
    useWallpaperAttachConfigQuery();

  // info 附加配置保存后重新拉取最新主题配置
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

  return {
    themeColor:
      attachConfig?.visualizationThemeColor ||
      DefaultWallpaperAttachConfig.visualizationThemeColor,
    gradientEnabled: !!attachConfig?.visualizationThemeGradientEnabled,
    gradientColor:
      attachConfig?.visualizationThemeGradientColor ||
      DEFAULT_VISUALIZATION_GRADIENT_COLOR,
  };
};
