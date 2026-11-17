/**
 * modelPromptSettings — 每模型提示配置的进程级读写入口。
 *
 * 存储位置：IdeYunaSettingsStore 快照 agent 子域的
 * modelPromptTemplates / modelDelegationTiers 字段（兼容历史顶层与 agentCustomization 键）；
 * 形状守卫与归一由 modelPromptCore.parseModelPromptSettings 统一处理。
 */

import { StoreStorageKey } from '../../../../consts';
import { getIdeYunaSettingsStore } from '../chat/ideYunaSettingsStore';
import {
  normalizeModelDelegationTierMap,
  normalizeModelPromptTemplateMap,
  parseModelPromptSettings,
  type ModelDelegationTierMap,
  type ModelPromptSettings,
  type ModelPromptTemplateMap,
} from './modelPromptCore';

/** 每模型提示模板设置键 */
export const MODEL_PROMPT_TEMPLATES_KEY = 'modelPromptTemplates';

/** 每模型委派档位设置键 */
export const MODEL_DELEGATION_TIERS_KEY = 'modelDelegationTiers';

/** 设置补丁中显式携带的每模型提示字段（未携带键不覆盖现值） */
export interface ModelPromptSettingsPatch {
  /** 模板映射（空对象 = 清空并回退默认提示） */
  modelPromptTemplates?: ModelPromptTemplateMap;
  /** 委派档位映射（空对象 = 清空并回退全局档位） */
  modelDelegationTiers?: ModelDelegationTierMap;
}

/** 判断是否为普通对象 */
function isRecordLike(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * 识别设置补丁中的每模型提示字段并归一化。
 * 仅返回显式携带的键；null/非法值归一为空映射（等价清空回退默认）。
 * @param raw 设置补丁的 agent 子域（未提供时返回 null）
 */
export function normalizeModelPromptSettingsFields(
  raw: unknown,
): ModelPromptSettingsPatch | null {
  if (!isRecordLike(raw)) {
    return null;
  }
  const patch: ModelPromptSettingsPatch = {};
  let touched = false;
  if (Object.prototype.hasOwnProperty.call(raw, MODEL_PROMPT_TEMPLATES_KEY)) {
    patch.modelPromptTemplates = normalizeModelPromptTemplateMap(raw[MODEL_PROMPT_TEMPLATES_KEY]);
    touched = true;
  }
  if (Object.prototype.hasOwnProperty.call(raw, MODEL_DELEGATION_TIERS_KEY)) {
    patch.modelDelegationTiers = normalizeModelDelegationTierMap(raw[MODEL_DELEGATION_TIERS_KEY]);
    touched = true;
  }
  return touched ? patch : null;
}

/**
 * 判断设置项 id 是否属于每模型提示配置。
 * @param id 点分设置 id
 */
export function isModelPromptSettingsId(id: string): boolean {
  return id === `agent.${MODEL_PROMPT_TEMPLATES_KEY}` || id === `agent.${MODEL_DELEGATION_TIERS_KEY}`;
}

/**
 * 通知提示词目录变更：失效线程级快照并广播，确保下一轮按新配置生效。
 * 通知失败不阻塞写入主流程。
 */
export async function notifyModelPromptSettingsChanged(): Promise<void> {
  try {
    const { notifyPromptCatalogChanged } = await import(
      '../../../nodeServer/server/ideAsync/agentBehaviorSettingsCore'
    );
    await notifyPromptCatalogChanged();
  } catch {
    // info 通知失败不阻塞设置保存
  }
}

/**
 * 读取每模型提示配置（缺失/损坏时返回空配置，默认提示与全局档位不变）。
 * @returns 归一后的模板与档位映射
 */
export function readModelPromptSettings(): ModelPromptSettings {
  const snapshot = getIdeYunaSettingsStore().get(StoreStorageKey.IdeYunaSettingsStore);
  return parseModelPromptSettings(snapshot);
}
