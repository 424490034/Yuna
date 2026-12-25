export interface DockItem {
  id: string;
  app: App;
  isPinned: boolean;
  order: number;
  type: SystemDockType;
}

export type App = {
  id: string;
  name: string;
  icon: string;
  isRunning: boolean;
  isMinimized: boolean;
  windowPosition?: { x: number; y: number };
  type: SystemDockType;
};

export enum SystemDockType {
  System = 'SYSTEM',
  YuanApp = 'YUNA-APP',
  CustomApp = 'CUSTOM-APP',
}

// info 快捷栏运行状态枚举
export enum DockRunningState {
  NotRunning = 'not-running',
  Running = 'running',
  Minimized = 'minimized',
  Focused = 'focused',
}

export enum DockInitMenuNames {
  User = 'USER',
  ControlPanel = 'CONTROL-PANEL',
  Network = 'NETWORK',
  Garbage = 'GARBAGE',
  Explorer = 'EXPLORER',
  Downloads = 'DOWNLOADS',
  Settings = 'SETTINGS',

  // info 下面为非常驻app
  ScreenSetting = 'SCREEN-SETTING',
  // info 下面为应用内置app
  Launchpad = 'LAUNCHPAD',
  CommonFiles = 'COMMON-FILES',
  WallpaperApp = 'WALLPAPER-APP',
  EdgeBrowser = 'EDGE-BROWSER',
  IdeApp = 'IDE-APP',
  OsaApp = 'OSA-APP',
  LocalLlm = 'LOCAL-LLM',
  ImagePrewApp = 'IMAGE-PREW-APP',
}

export enum IconSize {
  Large = 'large',
  Medium = 'medium',
  Small = 'small',
}

// info Dock停靠位置
export enum DockPosition {
  Top = 'top',
  Bottom = 'bottom',
  Left = 'left',
  Right = 'right',
}

export const isHorizontalDockPosition = (position: DockPosition) =>
  position === DockPosition.Top || position === DockPosition.Bottom;

export const isVerticalDockPosition = (position: DockPosition) =>
  position === DockPosition.Left || position === DockPosition.Right;

export const DockInitMenuNameDict = {
  [DockInitMenuNames.User]: '我的电脑',
  [DockInitMenuNames.ControlPanel]: '控制面板',
  [DockInitMenuNames.Network]: '网络',
  [DockInitMenuNames.Garbage]: '垃圾回收站',
  [DockInitMenuNames.Explorer]: '文件资源管理器',
  [DockInitMenuNames.Downloads]: '用户下载文件夹',
  [DockInitMenuNames.Settings]: '设置',
  [DockInitMenuNames.Launchpad]: '启动台',
  [DockInitMenuNames.CommonFiles]: '常用文件',
  [DockInitMenuNames.WallpaperApp]: '乐享壁纸',
  [DockInitMenuNames.EdgeBrowser]: '浏览器',
  [DockInitMenuNames.IdeApp]: 'coding agent',
  [DockInitMenuNames.OsaApp]: 'Super Agent',
  [DockInitMenuNames.LocalLlm]: '本地模型',
  [DockInitMenuNames.ScreenSetting]: '屏幕设置',
  [DockInitMenuNames.ImagePrewApp]: '乐享美图',
};

export const DockInitMenuLogo = {
  [DockInitMenuNames.User]: 'win/user',
  [DockInitMenuNames.ControlPanel]: 'win/kzmb',
  [DockInitMenuNames.Network]: 'win/newwork',
  [DockInitMenuNames.Garbage]: 'bin0',
  [DockInitMenuNames.Explorer]: 'explorer',
  [DockInitMenuNames.Downloads]: 'folder_download_two',
  [DockInitMenuNames.Settings]: 'win/settings',
  [DockInitMenuNames.Launchpad]: 'desktops',
  [DockInitMenuNames.CommonFiles]: 'win/folder',
  [DockInitMenuNames.WallpaperApp]: 'desktops',
  [DockInitMenuNames.EdgeBrowser]: 'browser',
  [DockInitMenuNames.IdeApp]: 'win/yuna-code',
  [DockInitMenuNames.OsaApp]: 'superagent',
  [DockInitMenuNames.LocalLlm]: 'local-llm',
  [DockInitMenuNames.ImagePrewApp]: 'imageAndVideo',
};

/** 是否属于用独立 Electron 窗口打开的内置 Dock 应用 */
export const isStandaloneDockApp = (appId: string): boolean =>
  appId === DockInitMenuNames.EdgeBrowser ||
  appId === DockInitMenuNames.IdeApp ||
  appId === DockInitMenuNames.OsaApp ||
  appId === DockInitMenuNames.LocalLlm;

export const DockInitMenuOptions = [
  {
    id: DockInitMenuNames.WallpaperApp,
    name: DockInitMenuNameDict[DockInitMenuNames.WallpaperApp],
    icon: DockInitMenuLogo[DockInitMenuNames.WallpaperApp],
    isRunning: false,
    isMinimized: false,
    windowPosition: { x: 600, y: 350 },
    type: SystemDockType.YuanApp,
  },
  {
    id: DockInitMenuNames.EdgeBrowser,
    name: DockInitMenuNameDict[DockInitMenuNames.EdgeBrowser],
    icon: DockInitMenuLogo[DockInitMenuNames.EdgeBrowser],
    isRunning: false,
    isMinimized: false,
    windowPosition: { x: 640, y: 360 },
    type: SystemDockType.YuanApp,
  },
  {
    id: DockInitMenuNames.IdeApp,
    name: DockInitMenuNameDict[DockInitMenuNames.IdeApp],
    icon: DockInitMenuLogo[DockInitMenuNames.IdeApp],
    isRunning: false,
    isMinimized: false,
    windowPosition: { x: 680, y: 370 },
    type: SystemDockType.YuanApp,
  },
  {
    id: DockInitMenuNames.OsaApp,
    name: DockInitMenuNameDict[DockInitMenuNames.OsaApp],
    icon: DockInitMenuLogo[DockInitMenuNames.OsaApp],
    isRunning: false,
    isMinimized: false,
    windowPosition: { x: 720, y: 380 },
    type: SystemDockType.YuanApp,
  },
  {
    id: DockInitMenuNames.LocalLlm,
    name: DockInitMenuNameDict[DockInitMenuNames.LocalLlm],
    icon: DockInitMenuLogo[DockInitMenuNames.LocalLlm],
    isRunning: false,
    isMinimized: false,
    windowPosition: { x: 760, y: 390 },
    type: SystemDockType.YuanApp,
  },
  {
    id: DockInitMenuNames.User,
    name: DockInitMenuNameDict[DockInitMenuNames.User],
    icon: DockInitMenuLogo[DockInitMenuNames.User],
    isRunning: false,
    isMinimized: false,
    windowPosition: { x: 100, y: 100 },
    type: SystemDockType.System,
  },
  {
    id: DockInitMenuNames.ControlPanel,
    name: DockInitMenuNameDict[DockInitMenuNames.ControlPanel],
    icon: DockInitMenuLogo[DockInitMenuNames.ControlPanel],
    isRunning: false,
    isMinimized: false,
    windowPosition: { x: 200, y: 150 },
    type: SystemDockType.System,
  },
  {
    name: DockInitMenuNameDict[DockInitMenuNames.Network],
    icon: DockInitMenuLogo[DockInitMenuNames.Network],
    id: DockInitMenuNames.Network,
    isRunning: false,
    isMinimized: false,
    windowPosition: { x: 300, y: 200 },
    type: SystemDockType.System,
  },
  {
    name: DockInitMenuNameDict[DockInitMenuNames.Garbage],
    icon: DockInitMenuLogo[DockInitMenuNames.Garbage],
    id: DockInitMenuNames.Garbage,
    isRunning: false,
    isMinimized: false,
    windowPosition: { x: 400, y: 250 },
    type: SystemDockType.System,
  },
  {
    name: DockInitMenuNameDict[DockInitMenuNames.Explorer],
    icon: DockInitMenuLogo[DockInitMenuNames.Explorer],
    id: DockInitMenuNames.Explorer,
    isRunning: false,
    isMinimized: false,
    windowPosition: { x: 400, y: 250 },
    type: SystemDockType.System,
  },
  {
    name: DockInitMenuNameDict[DockInitMenuNames.Downloads],
    icon: DockInitMenuLogo[DockInitMenuNames.Downloads],
    id: DockInitMenuNames.Downloads,
    isRunning: false,
    isMinimized: false,
    windowPosition: { x: 500, y: 300 },
    type: SystemDockType.System,
  },
  {
    name: DockInitMenuNameDict[DockInitMenuNames.Settings],
    icon: DockInitMenuLogo[DockInitMenuNames.Settings],
    id: DockInitMenuNames.Settings,
    isRunning: false,
    isMinimized: false,
    windowPosition: { x: 700, y: 400 },
    type: SystemDockType.System,
  },
];
