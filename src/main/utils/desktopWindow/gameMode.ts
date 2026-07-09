import { getNative } from './native';
import type { WebNative, GameModeEventPayload } from './native';
import { isDevelopment } from '../../config/config';
import { getGameModeConfig } from '../../config/gameMode';
import { debugLogger } from '../logger';
import { WallpaperAttachConfigStore } from '../nodeServer/store/desktopWallpaper/wallpaperAttachConfig';
import { monitorManager } from './monitorManager';
import {
  gamingDisplays,
  lastGamingState,
} from './state';
import { openDesktopWindowForMonitor } from './wallpaperWindow';

// info 本软件启动时进行窗口新增和性能检查注册
export async function initGameModeCheck(isInit?: boolean) {
  // info 初始化时打开壁纸窗口
  if (isInit) {
    openDesktopWindowForMonitor();
  }
  // info 节能模式不注册游戏模式原生监听
  const attachConfig = WallpaperAttachConfigStore.query();
  if (attachConfig.performanceMode === 'powerSaving') {
    await stopGameModeCheck();
    return;
  }
  const cfg = getGameModeConfig();
  if (!cfg.enabled) {
    return;
  }
  const web = getNative() as WebNative;
  if (typeof web.startGameModeMonitor === 'function') {
    web.startGameModeMonitor(cfg, async (payload: GameModeEventPayload) => {
      const displayIndex = payload.displayIndex ?? 0;
      const prev = lastGamingState.get(displayIndex) ?? false;
      if (payload.isGaming === prev) {
        if (isDevelopment) {
          debugLogger.info('游戏状态未改变', displayIndex);
        }
        return;
      }
      lastGamingState.set(displayIndex, payload.isGaming);
      if (payload.isGaming) {
        if (isDevelopment) {
          debugLogger.info('游戏开始', displayIndex);
        }
        gamingDisplays.add(displayIndex);
        // info 通过 MonitorManager 管理游戏模式暂停(close策略)
        monitorManager.pushReason('gameMode');
      } else {
        if (isDevelopment) {
          debugLogger.info('游戏结束', displayIndex);
        }
        gamingDisplays.delete(displayIndex);
        // info 无条件调用 removeReason(stop()后是no-op，不会产生副作用)
        monitorManager.removeReason('gameMode');
      }
    });
  }
}

// info 全局退出停止性能检查
export async function stopGameModeCheck() {
  const web = getNative() as WebNative;
  if (typeof web.stopGameModeMonitor === 'function') {
    web.stopGameModeMonitor();
  }
  gamingDisplays.clear();
}
