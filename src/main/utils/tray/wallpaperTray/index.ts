import { LastVideo, NextVideo, VideoPlayOrPause } from '../../desktopWindow';

export const getWallpaperTray = (): Electron.MenuItemConstructorOptions[] => {
  return [
    {
      label: '乐享壁纸',
      submenu: [
        {
          label: '上一壁纸',
          click: () => {
            LastVideo();
          },
        },
        {
          label: '播放/暂停',
          click: () => {
            VideoPlayOrPause();
          },
        },
        {
          label: '下一壁纸',
          click: () => {
            NextVideo();
          },
        },
      ],
    },
    {
      type: 'separator',
    },
  ];
};
