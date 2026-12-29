/**
 * 自动更新设置读取：主进程从 IDE 设置存储的 autoUpdate 域读取启动检查与差分下载开关。
 * 首次读取时执行一次性迁移：升级后自动检查开关统一重置为关闭。
 */

import { StoreStorageKey } from '../../../consts';
import { getIdeYunaSettingsStore } from '../../aiRuntime/ide/chat/ideYunaSettingsStore';
import {
  DEFAULT_AUTO_UPDATE_SETTINGS,
  migrateAutoUpdateSnapshotToDefaultOff,
  parseAutoUpdateSettings,
  type AutoUpdateSettings,
} from './autoUpdateSettingsCore';

/**
 * 读取当前自动更新设置（设置存储异常时回落默认值，不阻断更新流程）。
 * 未完成「默认关闭」迁移的旧快照会先重置开关并写回结构版本，之后用户自己的选择不再被重置。
 */
export function readAutoUpdateSettings(): AutoUpdateSettings {
  try {
    const store = getIdeYunaSettingsStore();
    const snapshot = store.get(StoreStorageKey.IdeYunaSettingsStore);
    const migrated = migrateAutoUpdateSnapshotToDefaultOff(snapshot);
    if (migrated) {
      store.set(StoreStorageKey.IdeYunaSettingsStore, migrated);
      return parseAutoUpdateSettings(migrated);
    }
    return parseAutoUpdateSettings(snapshot);
  } catch {
    return { ...DEFAULT_AUTO_UPDATE_SETTINGS };
  }
}
