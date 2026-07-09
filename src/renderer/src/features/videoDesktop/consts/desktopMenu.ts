export enum DesktopMenuKey {
  MediaLibrary = 'MEDIA_LIBRARY',
  MediaConfig = 'MEDIA_CONFIG',
  MediaAdd = 'MEDIA_ADD',
  MediaBatchAdd = 'MEDIA_BATCH_Add',
  WallpaperSettings = 'WALLPAPER_SETTINGS',
}

export const DesktopHiddenToolBar = [
  DesktopMenuKey.MediaAdd,
  DesktopMenuKey.MediaBatchAdd,
];

export const DesktopMenuDict = {
  [DesktopMenuKey.MediaLibrary]: '壁纸田园',
  [DesktopMenuKey.MediaConfig]: '本地服务',
  [DesktopMenuKey.WallpaperSettings]: '壁纸设置',
};

export const DesktopMenuOptions = [
  {
    label: DesktopMenuDict[DesktopMenuKey.MediaLibrary],
    value: DesktopMenuKey.MediaLibrary,
    icon: 'img/icon/videoDesktop/wallpapershophover.png',
  },
  {
    label: DesktopMenuDict[DesktopMenuKey.MediaConfig],
    value: DesktopMenuKey.MediaConfig,
    icon: 'img/icon/videoDesktop/localwallpaperhover.png',
  },
];
