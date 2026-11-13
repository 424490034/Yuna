// info 会话级设置视图：按 threadId 隔离 runtime override 层，全局层以磁盘真源水合
import { createLayeredSettings, type LayeredSettings } from './layeredSettingsCore';
import { lookupSetting } from './settingsRegistryCore';
import { persistGlobalSetting, readGlobalSettingsLayer } from './settingsStoreBackend';
import {
  isModelPromptSettingsId,
  notifyModelPromptSettingsChanged,
} from '../prompts/modelPromptSettings';

// info 会话设置注册表：threadId → 分层视图
const sessionSettings = new Map<string, LayeredSettings>();

// info lsp 段设置变更监听（回调由装配侧注入，避免本模块反向依赖 worker 客户端）
let lspSettingsChangeListener: ((id: string) => void) | null = null;

/** 注册 lsp 段设置变更监听（幂等覆盖；装配侧启动时调用一次） */
export function setLspSettingsChangeListener(listener: (id: string) => void): void {
  lspSettingsChangeListener = listener;
}

/** 判定是否为 lsp 段设置 id */
function isLspSettingId(id: string): boolean {
  return id.startsWith('lsp.');
}

// info 构造带磁盘真源的分层视图（全局层水合 + 全局写入落盘）
function createSessionSettings(): LayeredSettings {
  return createLayeredSettings({
    initialGlobal: readGlobalSettingsLayer(),
    persistGlobal: (id, value) => {
      const handle = lookupSetting(id);
      if (handle) {
        persistGlobalSetting(handle, value);
        // info 内核 LSP 配置变更：通知装配侧重载 worker 内核配置（尽力而为）
        if (isLspSettingId(id)) {
          try {
            lspSettingsChangeListener?.(id);
          } catch {
            /* info 监听器异常不阻断设置写入 */
          }
        }
        // info 每模型提示配置持久化后失效提示缓存，确保下一轮生效
        if (isModelPromptSettingsId(id)) {
          void notifyModelPromptSettingsChanged();
        }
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
