import os from 'os';
import { LogicFuncProps } from '../../../router';
import { WallpaperAttachConfigStore } from '../../../store/desktopWallpaper/wallpaperAttachConfig';
import {
  WallpaperAttachConfigType,
  DefaultWallpaperAttachConfig,
} from '../../../types/desktopWallpaper/wallpaperAttachConfig';
import {
  setWallpaperVolume,
  setWallpaperMute,
} from '../../../../desktopWindow';
import { IpcMainKey } from '../../../../../consts';
import { broadcastToAllWindows } from '../../../utils/ipcBroadcast';
import { monitorManager } from '../../../../desktopWindow/monitorManager';
import type { TaskbarAccentState } from '../../../../../types/native';

// info 编辑壁纸窗口附加配置请求类型
export type WallpaperAttachConfigEditRequest =
  Partial<WallpaperAttachConfigType>;

// info 编辑壁纸窗口附加配置响应类型
export type WallpaperAttachConfigEditResponse = WallpaperAttachConfigType;

type WallpaperAttachConfigEditProps = LogicFuncProps<
  WallpaperAttachConfigEditResponse,
  WallpaperAttachConfigEditRequest
>;

// info 需要实时应用的配置键(无需重建窗口即可生效)
const REALTIME_APPLY_KEYS: ReadonlySet<string> = new Set([
  'performanceMode',
  'wallpaperVolume',
  'wallpaperMuted',
  'taskbarAccent',
  'taskbarAccentState',
  'taskbarAccentColor',
]);

// info 编辑壁纸窗口附加配置
export default async function (
  requestData: WallpaperAttachConfigEditProps,
): Promise<WallpaperAttachConfigEditResponse> {
  const {
    requestBody: { body },
    mainWindow,
  } = requestData;

  // info Win10 强制逻辑：cornerPreference 和 windowTransparency 不允许配置
  const rel = os.release().split('.');
  const build = Number(rel[2] ?? '0');
  const isWin10 = build < 22000;
  if (isWin10) {
    body.cornerPreference = DefaultWallpaperAttachConfig.cornerPreference;
    body.windowTransparency = DefaultWallpaperAttachConfig.windowTransparency;
  }

  // info 实时应用音量/静音/任务栏透明化变更(无需重建窗口)
  const hasRealtimeChange = Object.keys(body).some((key) =>
    REALTIME_APPLY_KEYS.has(key),
  );
  if (hasRealtimeChange) {
    const currentConfig =
      WallpaperAttachConfigStore.query() ?? DefaultWallpaperAttachConfig;
    const mergedConfig = { ...currentConfig, ...body };
    const isPowerSavingMode = mergedConfig.performanceMode === 'powerSaving';

    if (isPowerSavingMode) {
      monitorManager.resetTaskbarAccentSafe();
    } else {
      // info F7 实时应用音量/静音
      if (mergedConfig.wallpaperMuted) {
        setWallpaperMute(true);
      } else {
        setWallpaperMute(false);
        setWallpaperVolume(mergedConfig.wallpaperVolume);
      }

      // info F8 实时应用任务栏透明化
      if (mergedConfig.taskbarAccent) {
        monitorManager.setTaskbarAccentSafe(
          mergedConfig.taskbarAccentState as TaskbarAccentState,
          mergedConfig.taskbarAccentColor,
        );
      } else {
        monitorManager.resetTaskbarAccentSafe();
      }
    }
  }

  const data = WallpaperAttachConfigStore.edit(body);
  // info 通知所有窗口附加配置已变更
  broadcastToAllWindows(mainWindow, IpcMainKey.WallpaperAttachConfigChanged);
  return data;
}
