import * as path from 'path';
import { app } from 'electron';
import { appPath } from '../../config/config';
import type { GameModeConfig } from '../../config/gameMode';
import type {
  AttachOptions,
  WallpaperLayerHealth,
  RecoveryStats,
  WindowsVersionInfo,
  NotificationState,
  PowerStatus,
  DisplayCoverageResult,
  TaskbarAccentState,
  TaskbarAppInfo,
  TaskbarAppThumbnailResult,
  TaskbarAppActionResult,
} from '../../types/native';

// info 游戏模式事件载荷类型
export type GameModeEventPayload = {
  isGaming: boolean;
  displayIndex?: number;
  processName?: string;
  windowClass?: string;
  gpu3D?: number;
  gpuVideoDecode?: number;
  isFullscreen?: boolean;
};

// info 原生模块类型定义
export type WebNative = {
  // info 核心 API
  attach: (handle: Buffer, options: AttachOptions) => boolean;
  detach: (handle: Buffer) => boolean;
  refresh: () => void;
  setCornerPreference: (handle: Buffer, value: number) => void;
  getWindowsVersion: () => WindowsVersionInfo;
  // info 游戏模式
  startGameModeMonitor?: (
    config: GameModeConfig,
    cb: (payload: GameModeEventPayload) => void,
  ) => boolean;
  stopGameModeMonitor?: () => boolean;
  // info 壁纸暂停/恢复
  pauseWallpaper: () => boolean;
  resumeWallpaper: () => boolean;
  pauseWallpaperWindow?: (handle: Buffer) => boolean;
  resumeWallpaperWindow?: (handle: Buffer) => boolean;
  refreshZOrder: () => boolean;
  // info 健康检查
  isWallpaperLayerHealthy: () => WallpaperLayerHealth;
  startHealthCheck: (intervalMs?: number) => boolean;
  stopHealthCheck: () => boolean;
  runHealthCheck: () => boolean;
  // info 恢复相关
  getRecoveryStats: () => RecoveryStats;
  forceRecovery: () => boolean;
  // info Explorer 监控
  checkExplorerCrash: () => boolean;
  getExplorerPid: () => number;
  // info 窗口覆盖检测
  isDisplayCovered: (
    left: number,
    top: number,
    right: number,
    bottom: number,
    threshold?: number,
  ) => boolean;
  isDesktopForeground: () => boolean;
  // info Win11 Raised Desktop
  setWindowLayered: (handle: Buffer, transparency?: number) => boolean;
  setRaisedDesktopStyle: (handle: Buffer) => boolean;
  // info 全屏应用检测
  isFullScreenApp?: () => boolean;
  getNotificationState?: () => NotificationState;
  // info 锁屏检测
  isSessionLocked?: () => boolean;
  // info 进程级音量控制
  getAppVolume?: (pid: number) => number;
  setAppVolume?: (pid: number, level: number) => boolean;
  getAppMute?: (pid: number) => boolean;
  setAppMute?: (pid: number, mute: boolean) => boolean;
  // info 任务栏透明化
  setTaskbarAccent?: (state: TaskbarAccentState, color: number) => boolean;
  resetTaskbarAccent?: () => boolean;
  // info 节电模式检测
  getPowerStatus?: () => PowerStatus;
  isBatterySaver?: () => boolean;
  // info 用户空闲检测
  getIdleTime?: () => number;
  isUserIdle?: (thresholdSeconds?: number) => boolean;
  // info 增强窗口覆盖检测
  isDisplayCoveredEx?: (
    left: number,
    top: number,
    right: number,
    bottom: number,
    threshold?: number,
  ) => DisplayCoverageResult;
  // info 任务栏应用
  taskbarApps?: (options?: {
    includeIcon?: boolean;
    includeThumbnail?: boolean;
    iconSize?: number;
  }) => TaskbarAppInfo[];
  taskbarAppThumbnail?: (
    hwnd: number,
    options?: { width?: number; height?: number },
  ) => TaskbarAppThumbnailResult;
  taskbarAppActivate?: (hwnd: number) => TaskbarAppActionResult;
};

// info 获取原生模块路径
function getNativeModulePath(): string {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'native', 'web-manage-pci.node');
  }
  return path.join(appPath, 'src/build/Release/web-manage-pci.node');
}

// info 获取原生模块实例
export function getNative() {
  const modulePath = getNativeModulePath();
  // eslint-disable-next-line global-require, @typescript-eslint/no-require-imports
  const web = require(modulePath);
  return web;
}
