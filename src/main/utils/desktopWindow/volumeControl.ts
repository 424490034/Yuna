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
import { IpcMainKey } from '../../consts';
import { WallpaperAttachConfigStore } from '../nodeServer/store/desktopWallpaper/wallpaperAttachConfig';
import {
  DefaultWallpaperAttachConfig,
  WallpaperAttachConfigType,
} from '../nodeServer/types/desktopWallpaper/wallpaperAttachConfig';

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

// info 设置所有壁纸进程音量(0-1)，返回是否全部设置成功
export function setWallpaperVolume(level: number): boolean {
  if (isPowerSavingMode()) return false;
  const web = getNative() as WebNative;
  if (typeof web.setAppVolume !== 'function') return false;
  const pids = getWallpaperPids();
  if (pids.length === 0) {
    debugLogger.info('[WallpaperVolume] setVolume skipped: 无可用壁纸进程PID');
    return false;
  }
  let allSuccess = true;
  for (const pid of pids) {
    try {
      const result = web.setAppVolume(pid, level);
      debugLogger.info(
        `[WallpaperVolume] setAppVolume pid=${pid}, level=${level}, result=${result}`,
      );
      if (!result) {
        allSuccess = false;
      }
    } catch (error) {
      errorLogger.log(
        'error',
        `[WallpaperVolume] setAppVolume error for pid ${pid}: ${error}`,
      );
      allSuccess = false;
    }
  }
  return allSuccess;
}

// info 设置所有壁纸进程静音状态，返回是否全部设置成功
export function setWallpaperMute(mute: boolean): boolean {
  if (isPowerSavingMode()) return false;
  const web = getNative() as WebNative;
  if (typeof web.setAppMute !== 'function') return false;
  const pids = getWallpaperPids();
  if (pids.length === 0) {
    debugLogger.info('[WallpaperVolume] setMute skipped: 无可用壁纸进程PID');
    return false;
  }
  let allSuccess = true;
  for (const pid of pids) {
    try {
      const result = web.setAppMute(pid, mute);
      debugLogger.info(
        `[WallpaperVolume] setAppMute pid=${pid}, mute=${mute}, result=${result}`,
      );
      if (!result) {
        allSuccess = false;
      }
    } catch (error) {
      errorLogger.log(
        'error',
        `[WallpaperVolume] setAppMute error for pid ${pid}: ${error}`,
      );
      allSuccess = false;
    }
  }
  return allSuccess;
}

// info 回退渲染端播放器音量控制(无声壁纸/图片壁纸无音频会话时保证静音/音量可感知)
function fallbackToRendererVolume(attachConfig: WallpaperAttachConfigType): void {
  // info 静音时下发音量0，非静音时下发实际音量(0-1)，渲染端按0-100换算
  const volume = attachConfig.wallpaperMuted ? 0 : attachConfig.wallpaperVolume;
  WallpaperWindows.forEach((item) => {
    // info 窗口未就绪时静默跳过
    if (item?.webContents) {
      item.webContents.send(IpcMainKey.WallpaperVideoMuted, [volume]);
    }
  });
  debugLogger.info(
    `[WallpaperVolume] 重试耗尽回退渲染端播放器音量控制 volume=${volume}`,
  );
}

// info 根据配置应用壁纸音量(静音优先，含重试与渲染端兜底机制)
export function applyWallpaperVolume(): void {
  const attachConfig =
    WallpaperAttachConfigStore.query() ?? DefaultWallpaperAttachConfig;
  if (isPowerSavingMode()) {
    setVolumeRetryCount(0);
    return;
  }
  const pids = getWallpaperPids();
  const retryCount = getVolumeRetryCount();

  // info 执行静音/音量设置并收集是否全部成功(音频会话未创建时原生层返回false)
  let allSuccess = true;
  if (pids.length > 0) {
    if (attachConfig.wallpaperMuted) {
      allSuccess = setWallpaperMute(true);
    } else {
      allSuccess =
        setWallpaperMute(false) && setWallpaperVolume(attachConfig.wallpaperVolume);
    }
  }

  // info pids为空 或 原生层设置失败(result=false)时重试，覆盖音频会话尚未创建的时序问题
  const needRetry = pids.length === 0 || !allSuccess;
  if (needRetry && retryCount < VOLUME_MAX_RETRY) {
    setVolumeRetryCount(retryCount + 1);
    debugLogger.info(
      `[WallpaperVolume] ${
        pids.length === 0 ? 'pids为空' : '设置结果失败'
      }，第${getVolumeRetryCount()}次重试，${VOLUME_RETRY_INTERVAL}ms后再次应用`,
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

  // info 重试耗尽仍失败时回退渲染端播放器音量控制
  if (needRetry) {
    fallbackToRendererVolume(attachConfig);
  }
}
