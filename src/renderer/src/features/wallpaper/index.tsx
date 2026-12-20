import React, { useEffect, useMemo } from 'react';
import { WallpaperMedia } from './components/WallpaperMedia';
import { useRouteData } from '../../hooks/useRouteData';
import { MacOSTheme } from './themes/macos';
import styled from 'styled-components';
import { useTaskbarInfo } from './apis/taskbar';
import { useWallpaperAttachConfigQuery } from '../videoDesktop/apis/attachConfig';
import { WallpaperMediaConfigProvider } from './providers/useWallpaperMediaConfig';
import { WallpaperVisibilityProvider } from './providers/WallpaperVisibilityProvider';
import { IpcMainKey } from '../../../../main/consts';
import { DefaultWallpaperAttachConfig } from '../../../../main/utils/nodeServer/types/desktopWallpaper/wallpaperAttachConfig';

export const WallpaperPage = () => {
  const [, { getRouteData }] = useRouteData();
  const pattern = getRouteData('pattern') as string;
  const [{ data: taskBar }] = useTaskbarInfo();
  // info 读取壁纸附加配置，获取任务栏内边距开关与可视化主题色
  const [{ data: attachConfig }, fetchAttachConfig] =
    useWallpaperAttachConfigQuery();
  // info 任务栏内边距开关，默认开启以保持原有行为
  const taskbarInsetsEnabled = attachConfig?.taskbarInsetsEnabled ?? true;

  // info 监听附加配置变更实时刷新主题色等配置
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

  const insets = useMemo(() => {
    // info 关闭开关或缺少任务栏信息时，壁纸占满整个屏幕
    if (!taskbarInsetsEnabled || !taskBar) {
      return { top: 0, right: 0, bottom: 0, left: 0 };
    }

    const edge = taskBar.edge;
    const h = taskBar.heightPx;
    const next =
      edge === 'bottom'
        ? { top: 0, right: 0, bottom: h, left: 0 }
        : edge === 'top'
          ? { top: h, right: 0, bottom: 0, left: 0 }
          : edge === 'left'
            ? { top: 0, right: 0, bottom: 0, left: h }
            : { top: 0, right: h, bottom: 0, left: 0 };

    return next;
  }, [taskBar, taskbarInsetsEnabled]);

  const wrapperStyle = useMemo(
    () => ({
      marginTop: insets.top,
      marginRight: insets.right,
      marginBottom: insets.bottom,
      marginLeft: insets.left,
    }),
    [insets],
  );

  return (
    <WallpaperMediaConfigProvider>
      <WallpaperVisibilityProvider>
        <Wrapper style={wrapperStyle} id="wallpaper-wrapper">
          {pattern === 'macos' ? (
            <MacOSTheme
              bottom={wrapperStyle.marginBottom}
              visualizationThemeColor={
                attachConfig?.visualizationThemeColor ??
                DefaultWallpaperAttachConfig.visualizationThemeColor
              }
              visualizationThemeGradientEnabled={
                !!attachConfig?.visualizationThemeGradientEnabled
              }
              visualizationThemeGradientColor={
                attachConfig?.visualizationThemeGradientColor ??
                DefaultWallpaperAttachConfig.visualizationThemeGradientColor
              }
            />
          ) : (
            <WallpaperMedia />
          )}
        </Wrapper>
      </WallpaperVisibilityProvider>
    </WallpaperMediaConfigProvider>
  );
};

const Wrapper = styled.div`
  height: 100vh;
`;
