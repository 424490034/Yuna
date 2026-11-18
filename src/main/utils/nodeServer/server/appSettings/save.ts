import type { LogicFuncProps } from '../../router';
import { Aria2Application } from '../../../aria2/Aria2Application';
import WindowClass from '../../mainWindow';
import { applyTrayTheme } from '../../../tray';
import { setTraySpeedText } from '../../../tray/status';
import { setOpenAtLogin } from '../../../appSettings/runtime';
import {
  normalizeAppSettingsPatch,
  readAppSettings,
  toConfigPatch,
  type AppSettingsSnapshot,
} from '../../../appSettings/config';

/** 保存应用设置请求 */
export interface SaveAppSettingsRequest {
  /** 待保存的设置补丁 */
  settings: unknown;
}

/** 保存应用设置响应 */
export interface SaveAppSettingsResponse {
  /** 保存后的完整设置 */
  settings: AppSettingsSnapshot;
  /** 是否需要重启应用 */
  restartRequired: boolean;
}

type SaveAppSettingsProps = LogicFuncProps<
  SaveAppSettingsRequest,
  SaveAppSettingsResponse
>;

/** 应用需要重启才能生效的配置 */
const RESTART_KEYS: Array<keyof AppSettingsSnapshot> = [
  'hardwareAcceleration',
];

/** 持久化设置到用户配置 */
const persistSettings = (settings: AppSettingsSnapshot) => {
  const manager = Aria2Application.configManager;
  if (!manager) {
    throw new Error('应用配置管理器未初始化');
  }
  Object.entries(toConfigPatch(settings)).forEach(([key, value]) => {
    manager.setUserConfig(key, value);
  });
};

/** 应用即时生效的副作用 */
const applySideEffects = (
  current: AppSettingsSnapshot,
  next: AppSettingsSnapshot,
) => {
  if (current.openAtLogin !== next.openAtLogin) {
    setOpenAtLogin(next.openAtLogin, Aria2Application.configManager);
  }
  if (current.trayTheme !== next.trayTheme) {
    applyTrayTheme(next.trayTheme);
  }
  if (!next.traySpeedometer) {
    setTraySpeedText('');
  }
  if (!next.showProgressBar) {
    const mainWindow = WindowClass.getMainWindow();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setProgressBar(0);
    }
  }
};

/** 保存宿主应用级设置 */
export default async function saveAppSettings({
  requestBody,
}: SaveAppSettingsProps): Promise<SaveAppSettingsResponse> {
  const manager = Aria2Application.configManager;
  if (!manager) {
    throw new Error('应用配置管理器未初始化');
  }
  const current = readAppSettings(manager);
  const patch = normalizeAppSettingsPatch(requestBody.body.settings);
  const next: AppSettingsSnapshot = { ...current, ...patch };
  const restartRequired = RESTART_KEYS.some(
    (key) => current[key] !== next[key],
  );

  persistSettings(next);
  applySideEffects(current, next);

  return { settings: next, restartRequired };
}
