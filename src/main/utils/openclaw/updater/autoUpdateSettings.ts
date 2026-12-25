/**
 * 自动更新设置读取：主进程从 IDE 设置存储的 autoUpdate 域读取启动检查与差分下载开关。
 */

import { StoreStorageKey } from '../../../consts';
import { getIdeYunaSettingsStore } from '../../aiRuntime/ide/chat/ideYunaSettingsStore';
import {
  DEFAULT_AUTO_UPDATE_SETTINGS,
  parseAutoUpdateSettings,
  type AutoUpdateSettings,
} from './autoUpdateSettingsCore';

/** 读取当前自动更新设置（设置存储异常时回落默认值，不阻断更新流程） */
export function readAutoUpdateSettings(): AutoUpdateSettings {
  try {
    const snapshot = getIdeYunaSettingsStore().get(StoreStorageKey.IdeYunaSettingsStore);
    return parseAutoUpdateSettings(snapshot);
  } catch {
    return { ...DEFAULT_AUTO_UPDATE_SETTINGS };
  }
}
