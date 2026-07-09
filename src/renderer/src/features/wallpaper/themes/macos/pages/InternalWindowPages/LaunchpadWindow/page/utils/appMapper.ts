import { App } from '../../../../../consts/dock';
import { LaunchpadAppItem } from '../types';

export const createAppFromLaunchpadItem = (app: LaunchpadAppItem): App => {
  return {
    id: app.launchValue,
    name: app.name,
    icon: app.iconPath || app.icon,
    isRunning: false,
    isMinimized: false,
    type: app.dockType,
  };
};
