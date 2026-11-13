/**
 * modelPromptSettings — 每模型提示配置的进程级读取入口。
 *
 * 与提示词覆盖同源：直接读 IdeYunaSettingsStore 快照顶层的
 * modelPromptTemplates / modelDelegationTiers 字段；
 * 形状守卫与归一由 modelPromptCore.parseModelPromptSettings 统一处理。
 */

import { StoreStorageKey } from '../../../../consts';
import { getIdeYunaSettingsStore } from '../chat/ideYunaSettingsStore';
import { parseModelPromptSettings, type ModelPromptSettings } from './modelPromptCore';

/**
 * 读取每模型提示配置（缺失/损坏时返回空配置，默认提示与全局档位不变）。
 * @returns 归一后的模板与档位映射
 */
export function readModelPromptSettings(): ModelPromptSettings {
  const snapshot = getIdeYunaSettingsStore().get(StoreStorageKey.IdeYunaSettingsStore);
  return parseModelPromptSettings(snapshot);
}
