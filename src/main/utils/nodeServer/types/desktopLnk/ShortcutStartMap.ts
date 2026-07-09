// info 软件内置快捷方式映射key
export enum ShortcutStartMap {
  // info 软件基础快捷方式映射

  // info 最大化/最小化
  YuanMaxOrMin = 'YUAN-MAX-OR-MIN',
  // info 全屏
  YuanFullScreen = 'YUAN-FULL-SCREEN',
  // info 乐享壁纸快捷方式映射

  // info 开启/关闭乐享壁纸
  WallpaperOpenOrClose = 'WALLPAPER-OPEN-OR-CLOSE',
  // info 播放/暂停乐享壁纸
  WallpaperRunOrPause = 'WALLPAPER-RUN-OR-PAUSE',
  // info 上一个乐享壁纸
  WallpaperLast = 'WALLPAPER-LAST',
  // info 下一个乐享壁纸
  WallpaperNext = 'WALLPAPER-NEXT',
  // info 乐享壁纸后退
  WallpaperBackPlays = 'WALLPAPER-BACK-PLAYS',
  // info 乐享壁纸前进
  WallpaperFastForWordPlays = 'WALLPAPER-FAST-FOR-WORD-PLAYS',
  // info 系统应用快捷方式映射

  // info 全局音视频播放/暂停
  GlobalAudioVideoToggle = 'GLOBAL-AUDIO-VIDEO-TOGGLE',
  // info 全局音视频上一曲
  GlobalAudioVideoPrev = 'GLOBAL-AUDIO-VIDEO-PREV',
  // info 全局音视频下一曲
  GlobalAudioVideoNext = 'GLOBAL-AUDIO-VIDEO-NEXT',

  // info 电脑录屏
  RecorderFullScreenShortcut = 'RECORDER-FULL-SCREEN-SHORTCUT',
  // info 电脑截图
  ScreenshotsShortcut = 'SCREENSHOT-SHORTCUT',
  // info 我的电脑 （此电脑）
  MyComputerShortcut = 'MY-COMPUTER-SHORTCUT',
  // info 回收站
  RecycleBinShortcut = 'RECYCLE-BIN-SHORTCUT',
  // info 控制面板
  ControlPanelShortcut = 'CONTROL-PANEL-SHORTCUT',
  // info 网络和共享中心
  NetworkShortcut = 'NETWORK-SHORTCUT',
  // info 文件资源管理器
  FileExplorerShortcut = 'FILE-EXPLORER--SHORTCUT',
  // info 设置面板
  SettingsShortcut = 'SETTING-SHORTCUT',
  // info 用户文件夹
  UserProfilesShortcut = 'USER-PROFILES-SHORTCUT',
}

export const ShortcutStartInitValueMap = {
  [ShortcutStartMap.YuanMaxOrMin]: 'Ctrl+M',
  [ShortcutStartMap.YuanFullScreen]: 'F11',
  [ShortcutStartMap.WallpaperOpenOrClose]: 'Ctrl+Alt+P',
  [ShortcutStartMap.WallpaperRunOrPause]: 'Ctrl+Alt+num5',
  [ShortcutStartMap.WallpaperLast]: 'Ctrl+Alt+num4',
  [ShortcutStartMap.WallpaperNext]: 'Ctrl+Alt+num6',
  [ShortcutStartMap.WallpaperBackPlays]: 'Ctrl+Alt+num7',
  [ShortcutStartMap.WallpaperFastForWordPlays]: 'Ctrl+Alt+num9',
};

export const ShortcutStartInitOptionsMap = [
  {
    name: ShortcutStartMap.WallpaperBackPlays,
    shortcut: ShortcutStartInitValueMap[ShortcutStartMap.WallpaperBackPlays],
    // info 是否全局注册
    // info false为应用内注册 仅在主窗口在前排时生效
    global: 1,
    open: 0,
    autoStart: 0,
    autoStartCount: 1,
  },
  {
    name: ShortcutStartMap.WallpaperFastForWordPlays,
    shortcut:
      ShortcutStartInitValueMap[ShortcutStartMap.WallpaperFastForWordPlays],
    // info 是否全局注册
    // info false为应用内注册 仅在主窗口在前排时生效
    global: 1,
    open: 0,
    autoStart: 0,
    autoStartCount: 1,
  },
  {
    name: ShortcutStartMap.YuanMaxOrMin,
    shortcut: ShortcutStartInitValueMap[ShortcutStartMap.YuanMaxOrMin],
    // info 是否全局注册
    // info false为应用内注册 仅在主窗口在前排时生效
    global: 1,
    open: 1,
    autoStart: 0,
    autoStartCount: 1,
  },
  {
    name: ShortcutStartMap.YuanFullScreen,
    shortcut: ShortcutStartInitValueMap[ShortcutStartMap.YuanFullScreen],
    global: 0,
    open: 1,
    autoStart: 0,
    autoStartCount: 1,
  },
  {
    name: ShortcutStartMap.WallpaperOpenOrClose,
    shortcut: ShortcutStartInitValueMap[ShortcutStartMap.WallpaperOpenOrClose],
    global: 1,
    open: 1,
    autoStart: 0,
    autoStartCount: 1,
  },
  {
    name: ShortcutStartMap.WallpaperRunOrPause,
    shortcut: ShortcutStartInitValueMap[ShortcutStartMap.WallpaperRunOrPause],
    global: 1,
    open: 1,
    autoStart: 0,
    autoStartCount: 1,
  },
  {
    name: ShortcutStartMap.WallpaperLast,
    shortcut: ShortcutStartInitValueMap[ShortcutStartMap.WallpaperLast],
    global: 1,
    open: 1,
    autoStart: 0,
    autoStartCount: 1,
  },
  {
    name: ShortcutStartMap.WallpaperNext,
    shortcut: ShortcutStartInitValueMap[ShortcutStartMap.WallpaperNext],
    global: 1,
    open: 1,
    autoStart: 0,
    autoStartCount: 1,
  },
];
