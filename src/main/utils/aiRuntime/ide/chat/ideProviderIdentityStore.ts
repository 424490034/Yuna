/**
 * ideProviderIdentityStore — 「身份预设」域设置读取核心
 *
 * 从 IDE Yuna 设置快照（ide-yuna-settings store）顶层 providerIdentity 键
 * 读取全局身份预设原始设置。供 IDE 聊天链路与 Feature Agent 模型解析层
 * 共享（原实现位于 ideChatService，为跨模块复用下沉为本叶模块）。
 */

import { StoreStorageKey } from '../../../../consts';
import { getIdeYunaSettingsStore } from './ideYunaSettingsStore';
import type { ProviderIdentitySettings } from './providerIdentityRuntime';

/**
 * 读取「身份预设」域设置（渲染层经 settings:set 写在快照顶层 providerIdentity 键）。
 * 非对象形状时返回 undefined，由身份运行时回退默认预设。
 */
export function readProviderIdentitySettings(): ProviderIdentitySettings | undefined {
  try {
    const snapshot = getIdeYunaSettingsStore().get(
      StoreStorageKey.IdeYunaSettingsStore,
    ) as { providerIdentity?: unknown } | undefined;
    const raw = snapshot?.providerIdentity;
    return raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as ProviderIdentitySettings)
      : undefined;
  } catch {
    return undefined;
  }
}
