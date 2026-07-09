import { getNative } from './native';
import type { WebNative } from './native';
import type {
  WallpaperLayerHealth,
  RecoveryStats,
} from '../../types/native';
import { VideoPlayOrPause } from './videoControl';
import { DesktopPlayKeys } from '../../../renderer/src/features/videoDesktop/consts/desktopPlay';

// info 暂停壁纸（隐藏窗口，保持进程）
export function pauseWallpaper(): boolean {
  const web = getNative() as WebNative;
  if (typeof web.pauseWallpaper === 'function') {
    const result = web.pauseWallpaper();
    // info 通知壁纸页面暂停视频播放，避免后台持续消耗资源
    VideoPlayOrPause(DesktopPlayKeys.Pause);
    return result;
  }
  return false;
}

// info 恢复壁纸（显示窗口）
export function resumeWallpaper(): boolean {
  const web = getNative() as WebNative;
  if (typeof web.resumeWallpaper === 'function') {
    const result = web.resumeWallpaper();
    // info 通知壁纸页面恢复视频播放
    VideoPlayOrPause(DesktopPlayKeys.Play);
    return result;
  }
  return false;
}

// info 检查壁纸层健康状态
export function isWallpaperLayerHealthy(): WallpaperLayerHealth | null {
  const web = getNative() as WebNative;
  if (typeof web.isWallpaperLayerHealthy === 'function') {
    return web.isWallpaperLayerHealthy();
  }
  return null;
}

// info 检测显示器是否被窗口覆盖
export function isDisplayCovered(
  left: number,
  top: number,
  right: number,
  bottom: number,
  threshold?: number,
): boolean {
  const web = getNative() as WebNative;
  if (typeof web.isDisplayCovered === 'function') {
    return web.isDisplayCovered(left, top, right, bottom, threshold);
  }
  return false;
}

// info 获取 Explorer 进程 PID
export function getExplorerPid(): number {
  const web = getNative() as WebNative;
  if (typeof web.getExplorerPid === 'function') {
    return web.getExplorerPid();
  }
  return -1;
}

// info 检测前台窗口是否为桌面
export function isDesktopForeground(): boolean {
  const web = getNative() as WebNative;
  if (typeof web.isDesktopForeground === 'function') {
    return web.isDesktopForeground();
  }
  return false;
}

// info 检测 Explorer 是否崩溃
export function checkExplorerCrash(): boolean {
  const web = getNative() as WebNative;
  if (typeof web.checkExplorerCrash === 'function') {
    return web.checkExplorerCrash();
  }
  return false;
}

// info 强制恢复壁纸
export function forceRecovery(): boolean {
  const web = getNative() as WebNative;
  if (typeof web.forceRecovery === 'function') {
    return web.forceRecovery();
  }
  return false;
}

// info 获取恢复统计
export function getRecoveryStats(): RecoveryStats | null {
  const web = getNative() as WebNative;
  if (typeof web.getRecoveryStats === 'function') {
    return web.getRecoveryStats();
  }
  return null;
}

// info 刷新壁纸窗口Z-Order
export function refreshZOrder(): boolean {
  const web = getNative() as WebNative;
  if (typeof web.refreshZOrder === 'function') {
    return web.refreshZOrder();
  }
  return false;
}
