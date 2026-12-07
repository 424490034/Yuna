import {
  isLastLayoutMode,
  SHELL_LAYOUT_MODE_PREFERENCE_KEY,
} from '../../../../shared/ide/windowLayoutPreference';
import { writePreferences } from '../../nodeServer/server/ideAsync/preferencesStoreCore';

/**
 * 记录最近使用的布局 surface，供“系统默认”启动窗口恢复
 * @param surface 窗口 surface
 */
export const recordLastLayoutMode = (surface: unknown): void => {
  if (!isLastLayoutMode(surface)) {
    return;
  }
  writePreferences({ [SHELL_LAYOUT_MODE_PREFERENCE_KEY]: surface });
};
