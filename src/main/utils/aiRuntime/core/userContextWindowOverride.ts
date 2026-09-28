 // info 用户配置的上下文窗口覆盖读取器
// info 用户在 IDE 设置中为模型填写的「上下文窗口（输入 token）」持久化于 IDE 设置 store；
// info agent session（DSH）路径此前仅依赖模式规则推断窗口，对中转自定义模型不可信，
// info 本模块按与渲染层计量条一致的键（条目 id 精确等于模型引用或模型名）读取用户显式配置，
// info 用户值优先级高于模式规则推断

import { StoreStorageKey } from '../../../consts';
import { getIdeYunaSettingsStore } from '../ide/chat/ideYunaSettingsStore';

// info IDE 设置快照中模型条目的最小形状（仅本模块关心的字段）
interface SettingsModelEntryShape {
  // info 条目 id（模型引用或模型名，与渲染层模型列表一致）
  id?: unknown;
  // info 用户配置的上下文窗口（未配置时缺省）
  contextWindowTokens?: unknown;
}

// info 读取用户配置的上下文窗口（匹配键：条目 id 精确等于 modelRef 或 modelId）
// info 未配置或非法值返回 undefined（由调用方回退模式规则推断）
export function resolveUserContextWindowOverride(
  modelRef: string,
  modelId: string,
): number | undefined {
  try {
    const snapshot = getIdeYunaSettingsStore().get(StoreStorageKey.IdeYunaSettingsStore) as
      | { models?: { entries?: SettingsModelEntryShape[] } }
      | undefined;
    const entries = snapshot?.models?.entries;
    if (!Array.isArray(entries)) return undefined;
    const candidates = new Set([modelRef, modelId].filter((key) => key.length > 0));
    const matched = entries.find(
      (entry) => typeof entry?.id === 'string' && candidates.has(entry.id),
    );
    const value = matched?.contextWindowTokens;
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return undefined;
    return Math.floor(value);
  } catch {
    // info 设置 store 不可用时回退模式规则（fail-open 到既有推断链）
    return undefined;
  }
}

// info 构造用户窗口覆盖能力段（未配置时返回空对象不覆盖模式规则值）
export function overrideContextWindowCaps(
  modelRef: string,
  modelId: string,
): { contextWindow: number } | Record<string, never> {
  const window = resolveUserContextWindowOverride(modelRef, modelId);
  return window !== undefined ? { contextWindow: window } : {};
}
