/**
 * pluginSettingsRegistration — 插件设置声明注册到设置注册表
 *
 * 口径：
 * - 设置 id 由插件前缀归一（plugin.<pluginKey>.<key>）；
 * - 幂等注册：已存在同 id 时跳过，重复刷新不抛错；
 * - 单个插件设置非法只跳过自身，不影响其他插件与核心设置。
 */

import {
  lookupSetting,
  registerSetting,
  type SettingDefinition,
} from '../settings/settingsRegistryCore';
import type { PluginSettingItem } from './pluginContributionExtended';

/** 注册结论 */
export interface PluginSettingRegistrationResult {
  /** 实际注册的设置 id */
  registered: string[];
  /** 跳过原因 */
  errors: string[];
}

/** 把插件设置条目转换为注册表定义 */
function toDefinition(item: PluginSettingItem): SettingDefinition {
  return {
    id: item.id,
    type: item.type,
    default: item.defaultValue,
    description: item.description,
    ...(item.enumValues ? { enumValues: item.enumValues } : {}),
  };
}

/** 幂等注册插件设置（重复 id 跳过） */
export function registerPluginSettingDefinitions(
  items: readonly PluginSettingItem[],
): PluginSettingRegistrationResult {
  const registered: string[] = [];
  const errors: string[] = [];
  for (const item of items) {
    if (lookupSetting(item.id)) {
      continue;
    }
    try {
      registerSetting(toDefinition(item));
      registered.push(item.id);
    } catch (error) {
      errors.push(
        `${item.id}：${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
  return { registered, errors };
}
