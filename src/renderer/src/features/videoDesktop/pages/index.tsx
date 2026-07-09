import { DesktopMenuKey } from '../consts/desktopMenu';
import { MediaAddPage } from './MediaAdd';
import { MediaBatchAdd } from './MediaBatchAdd';
import { MediaConfigPage } from './MediaConfig';
import { MediaLibraryPage } from './MediaLibrary';
import { WallpaperSettingsPage } from './WallpaperSettings';

export const VideoDesktopMenuTabPages = {
  [DesktopMenuKey.MediaLibrary]: MediaLibraryPage,
  [DesktopMenuKey.MediaConfig]: MediaConfigPage,
  [DesktopMenuKey.MediaAdd]: MediaAddPage,
  [DesktopMenuKey.MediaBatchAdd]: MediaBatchAdd,
  [DesktopMenuKey.WallpaperSettings]: WallpaperSettingsPage,
};
