// info 主进程等待窗口读取：根域 wait.windowMs 实时读取并归一
// info 存储位置：ide-yuna-settings electron-store 的 wait 子域

import { StoreStorageKey } from '../../../../consts';
import {
  readWaitWindowMsFromSettings,
  WAIT_WINDOW_DEFAULT_MS,
} from '../../../../../shared/ide/waitWindowSetting';
import { getIdeYunaSettingsStore } from '../chat/ideYunaSettingsStore';

/**
 * 读取全局等待窗口设置。
 * @returns 归一后的等待窗口（毫秒；0 = 沿用默认阶梯）
 */
export function readWaitWindowMs(): number {
  try {
    const snapshot = getIdeYunaSettingsStore().get(StoreStorageKey.IdeYunaSettingsStore);
    return readWaitWindowMsFromSettings(snapshot);
  } catch {
    return WAIT_WINDOW_DEFAULT_MS;
  }
}
