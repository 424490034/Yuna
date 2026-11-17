/**
 * ideYunaSettingsStore — IDE Yuna 设置存储进程级单例。
 *
 * 背景：主进程产物按 chunk 切分，引用同一模块的代码可能被复制进多个 chunk，
 * 各 chunk 内直接 `new Store({ name: 'ide-yuna-settings' })` 会形成多个带独立
 * 内存缓存的实例，写入方（settingsRpc）与读取方（审批门 / token 刷新 / 迁移 /
 * 用量统计）跨实例互不可见，导致「总是执行」等设置重启前不生效。
 *
 * 解法：实例挂载 globalThis（同一进程内跨 chunk 唯一的全局对象），
 * 所有消费方经 getIdeYunaSettingsStore() 取同一实例，内存缓存即权威。
 */

import Store from 'electron-store';
import { StoreStorageKey } from '../../../../consts';

/** globalThis 挂载键（跨 chunk 打包场景下定位共享实例） */
export const IDE_YUNA_SETTINGS_GLOBAL_KEY = '__yuna_ide_yuna_settings_store__';

/** globalThis 容器形状（避免宽松索引访问） */
interface IdeSettingsGlobalContainer {
  [IDE_YUNA_SETTINGS_GLOBAL_KEY]?: Store<Record<string, unknown>>;
}

/**
 * 获取 IDE Yuna 设置 electron-store 进程级单例。
 * 首次调用创建并挂载 globalThis，后续调用（含其他 chunk 内的模块副本）复用同一实例。
 */
export function getIdeYunaSettingsStore(): Store<Record<string, unknown>> {
  const container = globalThis as unknown as IdeSettingsGlobalContainer;
  if (!container[IDE_YUNA_SETTINGS_GLOBAL_KEY]) {
    container[IDE_YUNA_SETTINGS_GLOBAL_KEY] = new Store<Record<string, unknown>>({
      name: 'ide-yuna-settings',
    });
  }
  return container[IDE_YUNA_SETTINGS_GLOBAL_KEY];
}

/**
 * 读取 IDE Yuna 智能体设置域（`agent.*`）。
 * 设置快照挂在 IDE_YUNA_SETTINGS_STORE 根键下，直接按 `agent.x` 取值会读空。
 */
export function readIdeYunaAgentSettings(): Record<string, unknown> {
  try {
    const snapshot = getIdeYunaSettingsStore().get(StoreStorageKey.IdeYunaSettingsStore) as
      | Record<string, unknown>
      | undefined;
    if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
      return {};
    }
    const agent = snapshot.agent;
    return agent && typeof agent === 'object' && !Array.isArray(agent)
      ? (agent as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}
