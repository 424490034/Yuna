import { WindowRoute } from '../../../../../main/config/window';
import { useRouteData } from '../../../hooks/useRouteData';
import { DownloadOnboardingPage } from '../../downloadFiles/onboarding';
import { EdgeElectronPage } from '../../edgeElectron';
import { KKDesktopPage } from '../../kkDesktop';
import { RecorderFullPage } from '../../recorderFull';
import { ScreenshotsPage } from '../../screenshots';
import { TerminalIntegrationPage } from '../../terminalIntegration';
import { WallpaperPage } from '../../wallpaper';

import type { JSX } from "react";

export const usePageHandOut = function (): (() => JSX.Element) | undefined {
  const [, { getRouteData }] = useRouteData();

  const hashRouter = getRouteData('hashRouter') as WindowRoute | undefined;

  if (!hashRouter) {
    return;
  }

  const reactElementComp = {
    [WindowRoute.WallpaperRoute]: WallpaperPage,
    [WindowRoute.ScreenshotsRoute]: ScreenshotsPage,
    [WindowRoute.RecorderFullRoute]: RecorderFullPage,
    [WindowRoute.KKDesktopRoute]: KKDesktopPage,
    [WindowRoute.EdgeBrowserRoute]: EdgeElectronPage,
    [WindowRoute.TerminalIntegrationRoute]: TerminalIntegrationPage,
    [WindowRoute.DownloadOnboardingRoute]: DownloadOnboardingPage,
  };

  return reactElementComp?.[hashRouter as keyof typeof reactElementComp];
};
