import { DockInitMenuNames } from '../../consts/dock';
import CommonFilesWindowPage from './CommonFilesWindow';
import { ImagePrewWindowPage } from './ImagePrewWindow/page';
import { LaunchpadWindowPage } from './LaunchpadWindow/page';
import WallpaperWindowPage from './WallpaperWindow/pages';

export const InternalWindowPagesComp = {
  [DockInitMenuNames.Launchpad]: LaunchpadWindowPage,
  [DockInitMenuNames.CommonFiles]: CommonFilesWindowPage,
  [DockInitMenuNames.WallpaperApp]: WallpaperWindowPage,
  [DockInitMenuNames.ImagePrewApp]: ImagePrewWindowPage,
};

export type InternalWindowPageKey = keyof typeof InternalWindowPagesComp;
