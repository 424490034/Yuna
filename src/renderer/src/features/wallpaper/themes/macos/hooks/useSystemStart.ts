import { useCallback } from 'react';
import axios from 'axios';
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
import { getServePort } from '../../../../../../setupAxios';

/** 本地模型窗口打开请求进行中标记（防止 Dock 连点重复触发） */
let localLlmOpenPending = false;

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

  /** 打开 Yuna Super-agent（OSA）窗口（与 IDE 平级，主进程全局单例复用） */
  const openOsaApp = useCallback(() => {
    void window.electron?.osa.openWindow();
  }, []);

  /** 打开或聚焦本地模型管理窗口 */
  const openLocalLlmApp = useCallback(() => {
    if (localLlmOpenPending) return;
    localLlmOpenPending = true;
    void (async () => {
      try {
        const response = await axios.post(
          `http://127.0.0.1:${getServePort()}/api/yuna/window/open`,
          { action: 'openLocalLlm', yunaWinId: 'wallpaper' },
          { timeout: 15000 },
        );
        if (!response.data || response.data.ok !== true) {
          throw new Error('local_llm_window_open_failed');
        }
      } catch {
        /* 打开失败保持静默，用户可重试 */
      } finally {
        localLlmOpenPending = false;
      }
    })();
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
        [DockInitMenuNames.OsaApp]: openOsaApp,
        [DockInitMenuNames.LocalLlm]: openLocalLlmApp,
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
      openOsaApp,
      openLocalLlmApp,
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
