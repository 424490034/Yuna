import {
  App,
  DockInitMenuLogo,
  DockInitMenuNameDict,
  DockInitMenuNames,
  DockItem,
  SystemDockType,
} from '../consts/dock';

export const createLaunchpadInternalDockItem = (): DockItem => {
  const app: App = {
    id: DockInitMenuNames.Launchpad,
    name: DockInitMenuNameDict[DockInitMenuNames.Launchpad],
    icon: DockInitMenuLogo[DockInitMenuNames.Launchpad],
    isRunning: false,
    isMinimized: false,
    type: SystemDockType.YuanApp,
  };

  return {
    id: DockInitMenuNames.Launchpad,
    app,
    isPinned: false,
    order: -1,
    type: SystemDockType.YuanApp,
  };
};

export const createCommonFilesInternalDockItem = (): DockItem => {
  const app: App = {
    id: DockInitMenuNames.CommonFiles,
    name: DockInitMenuNameDict[DockInitMenuNames.CommonFiles],
    icon: DockInitMenuLogo[DockInitMenuNames.CommonFiles],
    isRunning: false,
    isMinimized: false,
    type: SystemDockType.YuanApp,
  };

  return {
    id: DockInitMenuNames.CommonFiles,
    app,
    isPinned: false,
    order: -1,
    type: SystemDockType.YuanApp,
  };
};
