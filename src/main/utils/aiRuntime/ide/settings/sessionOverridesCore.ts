// info 会话级设置视图：按 threadId 隔离 runtime override 层，全局层以磁盘真源水合
import { createLayeredSettings, type LayeredSettings } from './layeredSettingsCore';
import { lookupSetting } from './settingsRegistryCore';
import { persistGlobalSetting, readGlobalSettingsLayer } from './settingsStoreBackend';

// info 会话设置注册表：threadId → 分层视图
const sessionSettings = new Map<string, LayeredSettings>();

// info 构造带磁盘真源的分层视图（全局层水合 + 全局写入落盘）
function createSessionSettings(): LayeredSettings {
  return createLayeredSettings({
    initialGlobal: readGlobalSettingsLayer(),
    persistGlobal: (id, value) => {
      const handle = lookupSetting(id);
      if (handle) {
        persistGlobalSetting(handle, value);
      }
    },
  });
}

// info 取会话设置视图（不存在则创建）
export function getSessionSettings(threadId: string): LayeredSettings {
  let settings = sessionSettings.get(threadId);
  if (!settings) {
    settings = createSessionSettings();
    sessionSettings.set(threadId, settings);
  }
  return settings;
}

// info 销毁会话设置视图
export function disposeSessionSettings(threadId: string): void {
  sessionSettings.delete(threadId);
}

// info 清空全部会话设置（测试用）
export function clearSessionSettingsForTests(): void {
  sessionSettings.clear();
}
