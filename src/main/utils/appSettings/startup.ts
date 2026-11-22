import { app } from 'electron';
import Store from 'electron-store';
import { getConfigBasePath } from '../aria2/utils';
import {
  DEFAULT_APP_SETTINGS,
  readAppSettings,
  type AppSettingsConfigReader,
  type AppSettingsSnapshot,
} from './config';

/** 读取启动阶段应用设置，失败时使用默认值 */
export const readStartupAppSettings = (): AppSettingsSnapshot => {
  try {
    const store = new Store<Record<string, unknown>>({
      name: 'yuan-user',
      cwd: getConfigBasePath(),
    });
    const reader: AppSettingsConfigReader = {
      getUserConfig: <T,>(key?: string, defaultValue?: T): T =>
        store.get(key as string, defaultValue) as T,
    };
    return readAppSettings(reader);
  } catch {
    return { ...DEFAULT_APP_SETTINGS };
  }
};

/**
 * 应用硬件加速偏好
 * 必须在 app ready 之前调用，返回最终是否启用硬件加速
 */
export const applyHardwareAccelerationPreference = (): boolean => {
  const enabled = readStartupAppSettings().hardwareAcceleration;
  if (!enabled) {
    app.disableHardwareAcceleration();
  }
  return enabled;
};
