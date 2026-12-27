// info Agent 预设设置读取（主进程侧）：新会话默认模式落盘于 ide-yuna-settings 的 agentPresets 域

import { StoreStorageKey } from '../../../../consts';
import {
  normalizeAgentPresetSettings,
  type AgentPresetSettings,
} from '../../../../../shared/ide/agentPresetSettings';
import { getIdeYunaSettingsStore } from '../chat/ideYunaSettingsStore';

/** 读取设置根快照（失败或非法值返回空对象） */
function readSettingsRoot(): Record<string, unknown> {
  try {
    const stored = getIdeYunaSettingsStore().get(StoreStorageKey.IdeYunaSettingsStore) as
      | Record<string, unknown>
      | undefined;
    if (!stored || typeof stored !== 'object' || Array.isArray(stored)) {
      return {};
    }
    return stored;
  } catch {
    return {};
  }
}

/**
 * 读取 Agent 预设设置域（缺失或非法值统一回落默认）
 *
 * @returns 归一化后的设置
 */
export function readAgentPresetSettings(): AgentPresetSettings {
  return normalizeAgentPresetSettings(readSettingsRoot().agentPresets);
}

/**
 * 读取新会话默认预设模式
 *
 * @returns standard 或 ptc
 */
export function readNewSessionAgentPreset(): AgentPresetSettings['newSessionDefault'] {
  return readAgentPresetSettings().newSessionDefault;
}
