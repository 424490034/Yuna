import { app } from 'electron';
import type { LogicFuncProps } from '../../router';
import { Aria2Application } from '../../../aria2/Aria2Application';
import {
  OPEN_AT_LOGIN_ARGS,
  readAppSettings,
  type AppSettingsSnapshot,
} from '../../../appSettings/config';

/** 读取应用设置响应 */
export interface LoadAppSettingsResponse {
  /** 应用设置快照 */
  settings: AppSettingsSnapshot;
}

type LoadAppSettingsProps = LogicFuncProps<
  Record<string, never>,
  LoadAppSettingsResponse
>;

/** 读取设置并以系统开机启动状态为准 */
export const resolveAppSettingsSnapshot = (): AppSettingsSnapshot => {
  const manager = Aria2Application.configManager;
  if (!manager) {
    throw new Error('应用配置管理器未初始化');
  }
  const settings = readAppSettings(manager);
  try {
    settings.openAtLogin = app.getLoginItemSettings({
      args: OPEN_AT_LOGIN_ARGS,
    }).openAtLogin;
  } catch {
    // 系统查询失败时沿用配置值
  }
  return settings;
};

/** 读取宿主应用级设置 */
export default async function loadAppSettings(
  _props: LoadAppSettingsProps,
): Promise<LoadAppSettingsResponse> {
  return { settings: resolveAppSettingsSnapshot() };
}
