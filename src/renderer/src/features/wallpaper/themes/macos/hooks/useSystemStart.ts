import { useCallback } from 'react';
// import { useOpenDeskApp } from '../../../../../apis/contextMenu/desktopApp';
import {
  useDesktopControlPanel,
  useDesktopDownloads,
  useDesktopFileExplorer,
  useDesktopMyComputer,
  useDesktopNetwork,
  useDesktopRecycleBin,
  useDesktopSetting,
} from '../../../../../apis/desktop';
import { DockInitMenuNames } from '../consts/dock';
import { SystemSettingKeys } from '../../../../../consts/fileType';

export const useSystemStart = () => {
  // const [, openDeskApp] = useOpenDeskApp();
  const [{ loading: loadingMyComputer }, openMyComputer] =
    useDesktopMyComputer();
  const [{ loading: loadingRecycleBin }, openDesktopRecycleBin] =
    useDesktopRecycleBin();
  const [{ loading: loadingFileExplorer }, openDesktopFileExplorer] =
    useDesktopFileExplorer();
  const [{ loading: loadingControlPanel }, openControlPanel] =
    useDesktopControlPanel();
  const [{ loading: loadingNetwork }, openNetwork] = useDesktopNetwork();
  const [{ loading: loadingSystem }, openSystem] = useDesktopSetting();
  const [{ loading: loadingDownloads }, openDownloads] = useDesktopDownloads();

  /** 打开 Edge Electron 浏览器窗口 */
  const openEdgeBrowser = useCallback(() => {
    void window.electron?.edge.openWindow();
  }, []);

  /** 打开 Yuna IDE 独立窗口（主进程单例复用，已开窗口时置前聚焦） */
  const openIdeApp = useCallback(() => {
    void window.electron?.ide.openWindow();
  }, []);

  /** 打开 Yuna Harness 工作台窗口（与 IDE 平级，主进程全局单例复用） */
  const openHarnessApp = useCallback(() => {
    void window.electron?.harness.openWindow();
  }, []);

  /** 打开 Yuna Super-agent（OSA）窗口（与 IDE/Harness 平级，主进程全局单例复用） */
  const openOsaApp = useCallback(() => {
    void window.electron?.osa.openWindow();
  }, []);

  const handleDockInitAppStart = useCallback(
    (appid: DockInitMenuNames | string) => {
      return {
        [DockInitMenuNames.User]: openMyComputer,
        [DockInitMenuNames.Garbage]: openDesktopRecycleBin,
        [DockInitMenuNames.Explorer]: openDesktopFileExplorer,
        [DockInitMenuNames.ControlPanel]: openControlPanel,
        [DockInitMenuNames.Network]: openNetwork,
        [DockInitMenuNames.Settings]: openSystem,
        [DockInitMenuNames.Downloads]: openDownloads,
        [DockInitMenuNames.EdgeBrowser]: openEdgeBrowser,
        [DockInitMenuNames.IdeApp]: openIdeApp,
        [DockInitMenuNames.HarnessApp]: openHarnessApp,
        [DockInitMenuNames.OsaApp]: openOsaApp,
        [DockInitMenuNames.ScreenSetting]: () =>
          openSystem({
            data: {
              type: SystemSettingKeys.Display,
            },
          }),
      }[appid];
    },
    [
      openMyComputer,
      openDesktopRecycleBin,
      openDesktopFileExplorer,
      openControlPanel,
      openNetwork,
      openSystem,
      openDownloads,
      openEdgeBrowser,
      openIdeApp,
      openHarnessApp,
      openOsaApp,
    ],
  );
  return [
    {
      loadingMyComputer,
      loadingRecycleBin,
      loadingFileExplorer,
      loadingControlPanel,
      loadingNetwork,
      loadingSystem,
      loadingDownloads,
    },
    {
      onDockInitAppStart: handleDockInitAppStart,
    },
  ] as const;
};
