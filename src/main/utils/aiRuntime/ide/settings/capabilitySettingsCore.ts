// info IDE 工具能力设置读取（主进程侧）：浏览器引擎模式 + 电脑操作开关
// info 存储位置：ide-yuna-settings electron-store 的 capabilities 域（子键浅合并写入）

import { StoreStorageKey } from '../../../../consts';
import {
  normalizeCapabilitySettings,
  type CapabilitySettings,
} from '../../../../../shared/ide/capabilitySettings';
import { getIdeYunaSettingsStore } from '../chat/ideYunaSettingsStore';

/** 读取 IDE Yuna 设置全量快照（缺失或非法时返回空对象） */
function readSettingsRoot(): Record<string, unknown> {
  try {
    const stored = getIdeYunaSettingsStore().get(
      StoreStorageKey.IdeYunaSettingsStore,
    ) as Record<string, unknown> | undefined;
    if (!stored || typeof stored !== 'object' || Array.isArray(stored)) {
      return {};
    }
    return stored;
  } catch {
    return {};
  }
}

/** 读取工具能力设置（浏览器引擎模式 + 电脑操作开关） */
export function readCapabilitySettings(): CapabilitySettings {
  const root = readSettingsRoot();
  return normalizeCapabilitySettings(root.capabilities);
}

/** 读取当前浏览器引擎模式 */
export function readBrowserEngineMode(): CapabilitySettings['browserEngine'] {
  return readCapabilitySettings().browserEngine;
}

/** 读取电脑操作开关状态 */
export function isComputerOperationEnabled(): boolean {
  return readCapabilitySettings().computerEnabled;
}
