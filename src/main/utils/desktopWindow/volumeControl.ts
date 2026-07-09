import { getNative } from './native';
import type { WebNative } from './native';
import { debugLogger, errorLogger } from '../logger';
import {
  WallpaperWindows,
  setVolumeApplyTimer,
  getVolumeRetryCount,
  setVolumeRetryCount,
  VOLUME_MAX_RETRY,
  VOLUME_RETRY_INTERVAL,
} from './state';
import { WallpaperAttachConfigStore } from '../nodeServer/store/desktopWallpaper/wallpaperAttachConfig';
import { DefaultWallpaperAttachConfig } from '../nodeServer/types/desktopWallpaper/wallpaperAttachConfig';

// info 获取所有壁纸渲染进程PID
export function getWallpaperPids(): number[] {
  return WallpaperWindows.map((w) => {
    try {
      return w?.webContents?.getOSProcessId?.();
    } catch {
      return undefined;
    }
  }).filter((pid): pid is number => typeof pid === 'number' && pid > 0);
}

// info 判断是否处于节能模式
function isPowerSavingMode(): boolean {
  const attachConfig =
    WallpaperAttachConfigStore.query() ?? DefaultWallpaperAttachConfig;
  return attachConfig.performanceMode === 'powerSaving';
}

// info 设置所有壁纸进程音量(0-1)
export function setWallpaperVolume(level: number): void {
  if (isPowerSavingMode()) return;
  const web = getNative() as WebNative;
  if (typeof web.setAppVolume !== 'function') return;
  const pids = getWallpaperPids();
  if (pids.length === 0) {
    debugLogger.info('[WallpaperVolume] setVolume skipped: 无可用壁纸进程PID');
    return;
  }
  for (const pid of pids) {
    try {
      const result = web.setAppVolume(pid, level);
      debugLogger.info(
        `[WallpaperVolume] setAppVolume pid=${pid}, level=${level}, result=${result}`,
      );
    } catch (error) {
      errorLogger.log(
        'error',
        `[WallpaperVolume] setAppVolume error for pid ${pid}: ${error}`,
      );
    }
  }
}

// info 设置所有壁纸进程静音状态
export function setWallpaperMute(mute: boolean): void {
  if (isPowerSavingMode()) return;
  const web = getNative() as WebNative;
  if (typeof web.setAppMute !== 'function') return;
  const pids = getWallpaperPids();
  if (pids.length === 0) {
    debugLogger.info('[WallpaperVolume] setMute skipped: 无可用壁纸进程PID');
    return;
  }
  for (const pid of pids) {
    try {
      const result = web.setAppMute(pid, mute);
      debugLogger.info(
        `[WallpaperVolume] setAppMute pid=${pid}, mute=${mute}, result=${result}`,
      );
    } catch (error) {
      errorLogger.log(
        'error',
        `[WallpaperVolume] setAppMute error for pid ${pid}: ${error}`,
      );
    }
  }
}

// info 根据配置应用壁纸音量(静音优先，含重试机制)
export function applyWallpaperVolume(): void {
  const attachConfig =
    WallpaperAttachConfigStore.query() ?? DefaultWallpaperAttachConfig;
  if (isPowerSavingMode()) {
    setVolumeRetryCount(0);
    return;
  }
  const pids = getWallpaperPids();
  // info PID列表为空时重试(渲染进程可能尚未完全加载)
  if (pids.length === 0 && getVolumeRetryCount() < VOLUME_MAX_RETRY) {
    setVolumeRetryCount(getVolumeRetryCount() + 1);
    debugLogger.info(
      `[WallpaperVolume] pids为空，第${getVolumeRetryCount()}次重试，${VOLUME_RETRY_INTERVAL}ms后再次应用`,
    );
    setVolumeApplyTimer(
      setTimeout(() => {
        applyWallpaperVolume();
        setVolumeApplyTimer(null);
      }, VOLUME_RETRY_INTERVAL),
    );
    return;
  }
  // info 重置重试计数器
  setVolumeRetryCount(0);
  if (attachConfig.wallpaperMuted) {
    setWallpaperMute(true);
  } else {
    setWallpaperMute(false);
    setWallpaperVolume(attachConfig.wallpaperVolume);
  }
}
