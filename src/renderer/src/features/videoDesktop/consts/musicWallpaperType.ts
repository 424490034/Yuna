export enum MusicWallpaperTypeKeys {
  Desktop = 'desktop',
  AssignMusic = 'assignMusic',
  OnlyMusic = 'onlyMusic',
}

export const MusicWallpaperTypeDict = {
  [MusicWallpaperTypeKeys.Desktop]: '桌面音频可视化',
  [MusicWallpaperTypeKeys.AssignMusic]: '指定音乐可视化',
  [MusicWallpaperTypeKeys.OnlyMusic]: '仅播放音乐',
};

export const MusicWallpaperTypeOptions = [
  {
    label: MusicWallpaperTypeDict[MusicWallpaperTypeKeys.Desktop],
    value: MusicWallpaperTypeKeys.Desktop,
  },
  {
    label: MusicWallpaperTypeDict[MusicWallpaperTypeKeys.AssignMusic],
    value: MusicWallpaperTypeKeys.AssignMusic,
  },
  {
    label: MusicWallpaperTypeDict[MusicWallpaperTypeKeys.OnlyMusic],
    value: MusicWallpaperTypeKeys.OnlyMusic,
  },
];
