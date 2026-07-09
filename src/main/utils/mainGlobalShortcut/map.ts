import { ShortcutStartMap } from '../nodeServer/types/desktopLnk/ShortcutStartMap';
import {
  registerControlPanelShortcut,
  registerFileExplorerShortcut,
  registerGlobalAudioVideoNextShortcut,
  registerGlobalAudioVideoPrevShortcut,
  registerGlobalAudioVideoToggleShortcut,
  registerMyComputerShortcut,
  registerNetworkShortcut,
  registerRecorderFullScreenShortcut,
  registerRecycleBinShortcut,
  registerScreenshotsShortcut,
  registerSettingsShortcut,
  registerUserProfilesShortcut,
} from './systemShortcut';
import {
  registerWallpaperBackShortcut,
  registerWallpaperForWardShortcut,
  registerWallpaperLastShortcut,
  registerWallpaperNextShortcut,
  registerWallpaperOpenOrClose,
  registerWallpaperPlayOrPauseShortcut,
  registerWindowMinOrShow,
} from './wallpaperGlobalShortcut';

export const YuanPlatformShortcutMap = {
  [ShortcutStartMap.YuanMaxOrMin]: registerWindowMinOrShow,
  [ShortcutStartMap.WallpaperOpenOrClose]: registerWallpaperOpenOrClose,
  [ShortcutStartMap.WallpaperRunOrPause]: registerWallpaperPlayOrPauseShortcut,
  [ShortcutStartMap.WallpaperLast]: registerWallpaperLastShortcut,
  [ShortcutStartMap.WallpaperNext]: registerWallpaperNextShortcut,
  [ShortcutStartMap.WallpaperBackPlays]: registerWallpaperBackShortcut,
  [ShortcutStartMap.WallpaperFastForWordPlays]:
    registerWallpaperForWardShortcut,
  // info 全局音视频播放/暂停
  [ShortcutStartMap.GlobalAudioVideoToggle]:
    registerGlobalAudioVideoToggleShortcut,
  // info 全局音视频上一曲
  [ShortcutStartMap.GlobalAudioVideoPrev]: registerGlobalAudioVideoPrevShortcut,
  // info 全局音视频下一曲
  [ShortcutStartMap.GlobalAudioVideoNext]: registerGlobalAudioVideoNextShortcut,
  // info 电脑录屏
  [ShortcutStartMap.RecorderFullScreenShortcut]:
    registerRecorderFullScreenShortcut,
  // info 电脑截图
  [ShortcutStartMap.ScreenshotsShortcut]: registerScreenshotsShortcut,
  // info 系统自带应用快捷键注册
  // info 我的电脑 （此电脑）
  [ShortcutStartMap.MyComputerShortcut]: registerMyComputerShortcut,
  // info 回收站
  [ShortcutStartMap.RecycleBinShortcut]: registerRecycleBinShortcut,
  // info 控制面板
  [ShortcutStartMap.ControlPanelShortcut]: registerControlPanelShortcut,
  // info 网络和共享中心
  [ShortcutStartMap.NetworkShortcut]: registerNetworkShortcut,
  // info 文件资源管理器
  [ShortcutStartMap.FileExplorerShortcut]: registerFileExplorerShortcut,
  // info 设置面板
  [ShortcutStartMap.SettingsShortcut]: registerSettingsShortcut,
  // info 用户文件夹
  [ShortcutStartMap.UserProfilesShortcut]: registerUserProfilesShortcut,
};
