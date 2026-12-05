/**
 * personaPrompt — 由人设配置与人格文件构建静态提示词段。
 *
 * IDE 与跟随开关开启的非 IDE 运行时共用，保证同一人设注入一致。
 */
import { StoreStorageKey } from '../../../../consts';
import { getIdeYunaSettingsStore } from '../chat/ideYunaSettingsStore';
import { resolveDelegationPromptKey, type AgentBehavior } from '../prompts/agentBehaviorCore';
import {
  resolvePromptText,
  type PromptOverrideEntry,
  type PromptOverrideMap,
} from '../prompts/builtinPromptCatalog';
import type { PersonaFileSet } from './personaTypes';

/** 从设置快照读取提示词覆盖映射（形状守卫，损坏条目忽略） */
function readPromptOverrides(): PromptOverrideMap {
  const snapshot = getIdeYunaSettingsStore().get(StoreStorageKey.IdeYunaSettingsStore) as
    | { promptCatalog?: Record<string, unknown> }
    | undefined;
  const raw = snapshot?.promptCatalog as Record<string, unknown> | undefined;
  const overrides = raw?.overrides;
  if (!overrides || typeof overrides !== 'object' || Array.isArray(overrides)) {
    return {};
  }
  const out: PromptOverrideMap = {};
  for (const [key, entry] of Object.entries(overrides as Record<string, unknown>)) {
    if (
      entry &&
      typeof entry === 'object' &&
      !Array.isArray(entry) &&
      typeof (entry as PromptOverrideEntry).text === 'string' &&
      typeof (entry as PromptOverrideEntry).baseVersion === 'number'
    ) {
      out[key] = entry as PromptOverrideEntry;
    }
  }
  return out;
}

/**
 * 目录提示词解析（覆盖优先）
 * @param key 提示词 key
 * @param fallback 兜底文本
 * @returns 提示词文本
 */
function catalogText(key: string, fallback: string): string {
  return resolvePromptText(key, readPromptOverrides())?.text ?? fallback;
}

/**
 * 构建人设静态提示词段
 * @param input 人设配置与文件
 * @returns 提示词段；全部为空时返回空串
 */
export function buildPersonaPromptSection(
  input: {
    config: AgentBehavior & { injectionMode?: 'append' | 'replace' };
    files: PersonaFileSet;
    /** 是否叠加委派策略段（缺省 true 保持既有行为；单一蓝本接管委派时传 false） */
    includeDelegation?: boolean;
  },
  mode: 'append' | 'replace' = input.config.injectionMode ?? 'append',
): string {
  const { config, files } = input;
  const parts: string[] = [];
  // info 文件型人格优先注入（身份标识 / 核心人设 / 用户偏好 / 操作规则）
  const fileSections = [files.IDENTITY, files.SOUL, files.USER, files.AGENTS]
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
  if (fileSections.length > 0) {
    parts.push(fileSections.join('\n\n'));
  }
  // info 名字体系段
  const nameParts: string[] = [];
  if (config.agentName) {
    nameParts.push(`你的名字是「${config.agentName}」。`);
  }
  if (config.userNickname) {
    nameParts.push(`称呼用户为「${config.userNickname}」。`);
  }
  if (nameParts.length > 0) {
    parts.push(nameParts.join(''));
  }
  // info 身份介绍
  if (config.customIdentity) {
    parts.push(config.customIdentity);
  }
  // info 人设正文：自定义人设整体覆盖预设卡；仅非默认档且无自定义时取预设卡
  if (config.customPersona) {
    parts.push(config.customPersona);
  } else if (mode === 'append' && config.personality !== 'default') {
    const personaText = catalogText(`persona.${config.personality}`, '');
    if (personaText) {
      parts.push(personaText);
    }
  }
  // info 性格补充
  if (config.personalityNote) {
    parts.push(`性格补充：${config.personalityNote}`);
  }
  // info 委派策略（替换模式或显式关闭时不叠加；单一蓝本接管委派时传 includeDelegation=false）
  const delegationKey = resolveDelegationPromptKey(config.delegationBias);
  if (mode === 'append' && input.includeDelegation !== false && delegationKey) {
    const delegationText = catalogText(delegationKey, '');
    if (delegationText) {
      parts.push(delegationText);
    }
  }
  return parts.join('\n\n');
}
