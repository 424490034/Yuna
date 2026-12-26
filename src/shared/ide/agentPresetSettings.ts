// info Agent 预设设置契约：主进程与渲染层共用，保证“新会话默认模式”两侧归一一致

/** 可用的 Agent 预设模式（当前支持标准模式与 PTC 模式） */
export type AgentPresetMode = 'standard' | 'ptc';

/** Agent 预设设置域 */
export interface AgentPresetSettings {
  /** 新建会话默认使用的预设模式 */
  newSessionDefault: AgentPresetMode;
}

/** 默认设置：新会话保持标准模式 */
export const DEFAULT_AGENT_PRESET_SETTINGS: AgentPresetSettings = {
  newSessionDefault: 'standard',
};

/** 可选项白名单（用于渲染顺序与输入校验） */
export const AGENT_PRESET_MODES: readonly AgentPresetMode[] = ['standard', 'ptc'];

/**
 * 归一化单个预设模式：非法或缺失值统一回落标准模式
 *
 * @param raw 待校验原始值
 * @returns 合法的预设模式
 */
export function normalizeAgentPresetMode(raw: unknown): AgentPresetMode {
  return raw === 'ptc' ? 'ptc' : 'standard';
}

/**
 * 归一化 Agent 预设设置域：只保留白名单字段并回落默认值
 *
 * @param raw 待校验原始设置
 * @returns 完整合法的设置对象
 */
export function normalizeAgentPresetSettings(raw: unknown): AgentPresetSettings {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_AGENT_PRESET_SETTINGS };
  }
  const value = raw as Record<string, unknown>;
  return {
    newSessionDefault: normalizeAgentPresetMode(value.newSessionDefault),
  };
}
