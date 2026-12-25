/**
 * knowledgeSettingsReader — 知识库召回/回写设置读取入口
 *
 * 从 IDE 设置根快照读取 `knowledge.*` 平铺点分键；读取失败或缺失时回退默认值，
 * 供召回服务、回写服务与工具入口共用。
 */
import { StoreStorageKey } from '../../../../consts';
import { getIdeYunaSettingsStore } from '../chat/ideYunaSettingsStore';
import type {
  KnowledgeWritebackModelMode,
  KnowledgeWritebackPolicy,
} from '../../../nodeServer/types/ai/knowledgeType';
import {
  resolveKnowledgeRecallSettings,
  type KnowledgeRecallSettings,
} from './knowledgeRecallSettingsCore';

// info 回写相关设置面
export interface KnowledgeWritebackSettings {
  /** 全局回写策略 */
  writebackPolicy: KnowledgeWritebackPolicy;
  /** 回写模型选择模式 */
  writebackModelMode: KnowledgeWritebackModelMode;
}

// info 默认回写设置
export const KNOWLEDGE_WRITEBACK_SETTINGS_DEFAULTS: Readonly<KnowledgeWritebackSettings> = {
  writebackPolicy: 'conservative',
  writebackModelMode: 'base-first',
};

/**
 * 读取 IDE 设置根快照（异常时返回空对象）
 * @returns 设置根快照
 */
export function readKnowledgeSettingsRootSnapshot(): Record<string, unknown> {
  try {
    const snapshot = getIdeYunaSettingsStore().get(StoreStorageKey.IdeYunaSettingsStore) as
      | Record<string, unknown>
      | undefined;
    if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
      return {};
    }
    return snapshot;
  } catch {
    return {};
  }
}

/**
 * 读取归一后的知识库召回设置
 * @returns 召回设置
 */
export function readKnowledgeRecallSettings(): KnowledgeRecallSettings {
  return resolveKnowledgeRecallSettings(readKnowledgeSettingsRootSnapshot());
}

/**
 * 解析回写设置（平铺点分键，非法值回退默认）
 * @param raw 设置根快照
 * @returns 归一后的回写设置
 */
export function resolveKnowledgeWritebackSettings(
  raw: Record<string, unknown>,
): KnowledgeWritebackSettings {
  const rawPolicy = raw['knowledge.writebackPolicy'];
  const rawMode = raw['knowledge.writebackModelMode'];
  return {
    writebackPolicy:
      rawPolicy === 'proactive' || rawPolicy === 'conservative'
        ? rawPolicy
        : KNOWLEDGE_WRITEBACK_SETTINGS_DEFAULTS.writebackPolicy,
    writebackModelMode:
      rawMode === 'base-first' || rawMode === 'session-only'
        ? rawMode
        : KNOWLEDGE_WRITEBACK_SETTINGS_DEFAULTS.writebackModelMode,
  };
}

/**
 * 读取归一后的回写设置
 * @returns 回写设置
 */
export function readKnowledgeWritebackSettings(): KnowledgeWritebackSettings {
  return resolveKnowledgeWritebackSettings(readKnowledgeSettingsRootSnapshot());
}
