import { DockItem, SystemDockType } from '../../../../../consts/dock';

export type LaunchpadAppSource = 'system' | 'yuna' | 'yuan' | 'desktop';

export type LaunchpadAppItem = {
  id: string;
  name: string;
  icon: string;
  source: LaunchpadAppSource;
  dockType: SystemDockType;
  launchValue: string;
  desktopLnkPath?: string;
  iconPath: string;
  searchableText: string;
  isPinnedToDock: boolean;
  dockItem?: DockItem;
};
