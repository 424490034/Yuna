/**
 * agentCapabilityToolSettingsCore — Agent 能力工具总开关读取
 *
 * 存储位置：ide-yuna-settings electron-store 的 tools 域。
 * 口径：仅显式 true 开启；缺失、非布尔或读取异常一律回落 false。
 */

import { StoreStorageKey } from '../../../../consts';
import { getIdeYunaSettingsStore } from '../chat/ideYunaSettingsStore';

/** 归一化总开关：仅 true 视为开启 */
export function normalizeAgentCapabilityToolsEnabled(raw: unknown): boolean {
  return raw === true;
}

/** 读取 Agent 能力工具总开关，读取失败回落 false */
export function readAgentCapabilityToolsEnabled(): boolean {
  try {
    const root = getIdeYunaSettingsStore().get(
      StoreStorageKey.IdeYunaSettingsStore,
    ) as Record<string, unknown> | undefined;
    const tools = root?.tools;
    if (!tools || typeof tools !== 'object' || Array.isArray(tools)) {
      return false;
    }
    return normalizeAgentCapabilityToolsEnabled(
      (tools as Record<string, unknown>).agentCapabilityToolsEnabled,
    );
  } catch {
    return false;
  }
}
