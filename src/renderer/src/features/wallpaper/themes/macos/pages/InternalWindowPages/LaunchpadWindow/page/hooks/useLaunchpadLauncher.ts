import { useCallback, useRef } from 'react';
import { useOpenDeskApp } from '../../../../../../../../../apis/contextMenu/desktopApp';
import { useDesktop } from '../../../../../providers';
import { useSystemStart } from '../../../../../hooks/useSystemStart';
import { LaunchpadAppItem } from '../types';

export const useLaunchpadLauncher = (): {
  openLaunchpadApp: (params: { app: LaunchpadAppItem }) => Promise<void>;
} => {
  const { openInternalApp, closeInternalApp, dockItems } = useDesktop();
  const [, openDeskApp] = useOpenDeskApp();
  const [, { onDockInitAppStart }] = useSystemStart();

  /** dockItems 的 ref 引用，避免将其作为 useCallback 依赖导致回调频繁重建 */
  const dockItemsRef = useRef(dockItems);
  dockItemsRef.current = dockItems;

  const openLaunchpadApp = useCallback(
    async (params: { app: LaunchpadAppItem }) => {
      const { app } = params;

      // 兼容旧版本 source 标识 'yuan'
      if (app.source === 'yuna' || app.source === 'yuan') {
        // info 优先匹配系统启动映射（Edge浏览器/IDE 等独立窗口应用），未命中再走内嵌窗口
        const openHandler = onDockInitAppStart(app.launchValue);

        if (openHandler) {
          openHandler();
          closeInternalApp();
          return;
        }

        const dockItem = app.dockItem ?? dockItemsRef.current.find((item) => item.id === app.id);

        if (dockItem) {
          openInternalApp(dockItem);
          return;
        }
      }

      if (app.source === 'system') {
        const openHandler = onDockInitAppStart(app.launchValue);

        if (openHandler) {
          openHandler();
          closeInternalApp();
        }

        return;
      }

      await openDeskApp({
        data: {
          lnkPath: app.desktopLnkPath ?? app.launchValue,
        },
      });
      closeInternalApp();
    },
    [closeInternalApp, onDockInitAppStart, openDeskApp, openInternalApp],
  );

  return { openLaunchpadApp };
};
