// info 统一 re-export 所有模块，保证外部 import 路径不变
// info 原先从 '../desktopWindow' 或 '../../desktopWindow' 导入的代码无需任何修改

// info 原生模块
export { getNative } from './native';
export type { WebNative, GameModeEventPayload } from './native';

// info 共享状态
export { WallpaperWindows } from './state';

// info 壁纸窗口生命周期
export {
  openDesktopWindow,
  createDesktopWindow,
  closeWallpaper,
  hideWallpaperWindowByMonitor,
  openDesktopWindowForMonitor,
  autoAdjustWindow,
} from './wallpaperWindow';

// info 视频 IPC 控制
export {
  AssignVideoMuted,
  checkoutPlayerList,
  VideoMuted,
  backVideoPlayer,
  LastVideo,
  NextVideo,
  VideoPlayOrPause,
  VideoAssignedPlay,
  AssignVideoPlay,
  initThumbarMenus,
} from './videoControl';

// info 壁纸健康/恢复/attach API
export {
  pauseWallpaper,
  resumeWallpaper,
  resetWallpaperVisibilityState,
  cancelWallpaperResume,
  isWallpaperLayerHealthy,
  isDisplayCovered,
  getExplorerPid,
  isDesktopForeground,
  checkExplorerCrash,
  forceRecovery,
  getRecoveryStats,
  refreshZOrder,
} from './wallpaperHealth';

// info 系统监控 API
export {
  isFullScreenApp,
  getNotificationState,
  isSessionLocked,
  getAppVolume,
  setAppVolume,
  getAppMute,
  setAppMute,
  setTaskbarAccent,
  resetTaskbarAccent,
  getPowerStatus,
  isBatterySaver,
  getIdleTime,
  isUserIdle,
  isDisplayCoveredEx,
} from './systemMonitor';

// info 进程级音量控制
export {
  getWallpaperPids,
  setWallpaperVolume,
  setWallpaperMute,
  applyWallpaperVolume,
} from './volumeControl';

// info 游戏模式
export { initGameModeCheck, stopGameModeCheck } from './gameMode';

// info 监控管理器(已存在)
export {
  monitorManager,
  createFullScreenCheckFn,
  createIdleCheckFn,
  createBatterySaverCheckFn,
  createLockScreenCheckFn,
} from './monitorManager';
export type { PauseReason } from './monitorManager';
