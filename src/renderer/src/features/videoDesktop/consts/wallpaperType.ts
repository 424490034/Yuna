export enum WallpaperTypeKeys {
  Video = 'video',
  Image = 'image',
}

export const WallpaperTypeDict = {
  [WallpaperTypeKeys.Video]: '视频壁纸',
  [WallpaperTypeKeys.Image]: '图片壁纸',
};

export const WallpaperTypeOptions = [
  {
    label: WallpaperTypeDict[WallpaperTypeKeys.Video],
    value: WallpaperTypeKeys.Video,
  },
  {
    label: WallpaperTypeDict[WallpaperTypeKeys.Image],
    value: WallpaperTypeKeys.Image,
  },
];
