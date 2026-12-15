import type { BrowserWindow } from 'electron';
import { getNative } from './native';
import type { WebNative } from './native';
import type {
  WallpaperLayerHealth,
  RecoveryStats,
} from '../../types/native';
import {
  queryDesktopVideoPlayStatus,
  VideoPlayOrPause,
} from './videoControl';
import { DesktopPlayKeys } from '../../../renderer/src/features/videoDesktop/consts/desktopPlay';
import { WallpaperWindows } from './state';
import { IpcMainKey } from '../../consts';
import { debugLogger } from '../logger';

// info 多显示器恢复错峰间隔(ms)
const WALLPAPER_RESUME_STAGGER_MS = 200;

// info 可见性操作代际令牌，用于取消进行中的错峰恢复
let visibilityGeneration = 0;

// info 记录可见性挂起前的播放状态，恢复时还原以免覆盖用户手动暂停
let playbackStatusBeforeSuspend: DesktopPlayKeys | null = null;

// info 重置可见性挂起状态并取消进行中的错峰恢复
export function resetWallpaperVisibilityState(): void {
  visibilityGeneration += 1;
  playbackStatusBeforeSuspend = null;
}

// info 取消进行中的错峰恢复（保留已记录的播放状态，供紧接其后的暂停使用）
export function cancelWallpaperResume(): void {
  visibilityGeneration += 1;
}

// info 等待指定时间用于错峰恢复
function wait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

// info 获取当前存活的壁纸窗口
function getAliveWallpaperWindows(): BrowserWindow[] {
  return WallpaperWindows.filter(
    (win): win is BrowserWindow => Boolean(win) && !win.isDestroyed(),
  );
}

// info 通知渲染层挂起或恢复运行态（停止/恢复 rAF、定时器与轮询）
function sendWallpaperVisibility(
  win: BrowserWindow,
  suspended: boolean,
): void {
  if (!win || win.isDestroyed() || win.webContents.isDestroyed()) return;
  try {
    win.webContents.send(IpcMainKey.WallpaperVisibilityChange, [suspended]);
  } catch {
    // info 窗口销毁过程中发送失败时忽略
  }
}

// info 暂停壁纸（隐藏窗口，保持进程）
export function pauseWallpaper(): boolean {
  const web = getNative() as WebNative;
  const hasPerWindowPause = typeof web.pauseWallpaperWindow === 'function';
  const hasGlobalPause = typeof web.pauseWallpaper === 'function';
  if (!hasPerWindowPause && !hasGlobalPause) {
    return false;
  }

  // info 递增代际令牌，取消可能仍在进行中的错峰恢复
  visibilityGeneration += 1;

  // info 仅首次挂起时记录原始播放状态，重复暂停不覆盖
  if (playbackStatusBeforeSuspend === null) {
    playbackStatusBeforeSuspend = queryDesktopVideoPlayStatus();
  }

  const windows = getAliveWallpaperWindows();
  // info 逐窗口暂停并记录原生调用结果，全部失败时由调用方回退关闭窗口
  let nativeResult = false;
  windows.forEach((win) => {
    sendWallpaperVisibility(win, true);
    if (hasPerWindowPause) {
      try {
        if (web.pauseWallpaperWindow?.(win.getNativeWindowHandle())) {
          nativeResult = true;
        }
      } catch {
        // info 窗口可能已销毁，忽略单个窗口暂停异常
      }
    }
  });
  if (hasPerWindowPause) {
    // info 已无存活窗口时视为暂停成功
    if (windows.length === 0) nativeResult = true;
  } else {
    nativeResult = Boolean(web.pauseWallpaper());
  }

  // info 通知壁纸页面暂停视频播放，避免后台持续消耗资源
  void VideoPlayOrPause(DesktopPlayKeys.Pause);
  debugLogger.info(
    `[Wallpaper] 暂停完成: windows=${windows.length}, nativeResult=${nativeResult}`,
  );
  return nativeResult;
}

// info 恢复壁纸（按显示器错峰显示窗口，避免解锁瞬间集中重建渲染表面）
export async function resumeWallpaper(): Promise<boolean> {
  const web = getNative() as WebNative;
  const hasPerWindowResume = typeof web.resumeWallpaperWindow === 'function';
  const hasGlobalResume = typeof web.resumeWallpaper === 'function';
  if (!hasPerWindowResume && !hasGlobalResume) {
    return false;
  }

  // info 递增代际令牌并记录开始时间用于诊断
  const generation = ++visibilityGeneration;
  const startedAt = Date.now();
  const windows = getAliveWallpaperWindows();
  // info 逐窗口恢复并记录原生调用结果，全部失败时由调用方回退重建窗口
  let nativeResult = hasPerWindowResume ? windows.length === 0 : false;
  if (!hasPerWindowResume) {
    nativeResult = Boolean(web.resumeWallpaper());
  }
  for (let index = 0; index < windows.length; index += 1) {
    if (index > 0) {
      await wait(WALLPAPER_RESUME_STAGGER_MS);
    }
    // info 等待期间发生新的暂停或恢复时，终止本次错峰流程
    if (generation !== visibilityGeneration) {
      debugLogger.info('[Wallpaper] 恢复被新的可见性操作中断');
      return true;
    }
    const win = windows[index];
    if (!win || win.isDestroyed()) continue;
    if (hasPerWindowResume) {
      try {
        if (web.resumeWallpaperWindow?.(win.getNativeWindowHandle())) {
          nativeResult = true;
        }
      } catch {
        // info 窗口可能已销毁，忽略单个窗口恢复异常
      }
    }
    sendWallpaperVisibility(win, false);
  }

  // info 全部窗口恢复后统一校正一次 Z-order
  if (typeof web.refreshZOrder === 'function') {
    try {
      web.refreshZOrder();
    } catch {
      // info Z-order 校正失败时不影响恢复流程
    }
  }

  // info 仅还原本次挂起前记录的播放状态，未配对恢复不覆盖用户手动暂停
  let restorePlayStatus: DesktopPlayKeys | null = null;
  if (playbackStatusBeforeSuspend !== null) {
    restorePlayStatus = playbackStatusBeforeSuspend;
    playbackStatusBeforeSuspend = null;
    void VideoPlayOrPause(restorePlayStatus);
  }
  debugLogger.info(
    `[Wallpaper] 恢复完成: windows=${windows.length}, elapsed=${Date.now() - startedAt}ms, playStatus=${restorePlayStatus ?? 'unchanged'}, nativeResult=${nativeResult}`,
  );
  return nativeResult;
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
