import type { MacMenuItem } from '../../providers/ContextMenuProvider';
import { MacDesktopMenus } from './desktop';
import { MacDockMenus, MacSystemDockMenus } from './dock';
import { MacLaunchpadAppMenus } from './launchpad';
import { MacWindowMenus } from './window';
import { MacKKOrbMenus } from './kkOrb';

export enum MacContextMenuKeys {
  Desktop = 'macDesktop',
  Dock = 'macDock',
  SystemDock = 'systemDock',
  LaunchpadApp = 'launchpadApp',
  Window = 'macWindow',
  KKOrb = 'kkOrb',
}

export const MacContextMenuConfigs: Record<
  MacContextMenuKeys,
  { width: number; secwid: number }
> = {
  [MacContextMenuKeys.Desktop]: { width: 312, secwid: 200 },
  [MacContextMenuKeys.Dock]: { width: 200, secwid: 200 },
  [MacContextMenuKeys.SystemDock]: { width: 200, secwid: 200 },
  [MacContextMenuKeys.LaunchpadApp]: { width: 200, secwid: 200 },
  [MacContextMenuKeys.Window]: { width: 240, secwid: 200 },
  [MacContextMenuKeys.KKOrb]: { width: 200, secwid: 200 },
};

export const MacContextMenuData: Record<MacContextMenuKeys, MacMenuItem[]> = {
  [MacContextMenuKeys.Desktop]: MacDesktopMenus,
  [MacContextMenuKeys.Dock]: MacDockMenus,
  [MacContextMenuKeys.SystemDock]: MacSystemDockMenus,
  [MacContextMenuKeys.LaunchpadApp]: MacLaunchpadAppMenus,
  [MacContextMenuKeys.Window]: MacWindowMenus,
  [MacContextMenuKeys.KKOrb]: MacKKOrbMenus,
};
