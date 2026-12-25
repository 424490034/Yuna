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

// info 设置更新补丁（仅显式提供的字段生效）
export interface KnowledgeSettingsPatchInput {
  /** 自动召回最大条数 0–10 */
  autoRecallLimit?: unknown;
  /** 最低归一相关性 0–1 */
  autoRecallMinScore?: unknown;
  /** 召回字符预算 500–20000 */
  recallMaxChars?: unknown;
  /** 回写策略 conservative/proactive */
  writebackPolicy?: unknown;
  /** 回写模型模式 base-first/session-only */
  writebackModelMode?: unknown;
}

// info 归一后的设置视图
export interface KnowledgeSettingsView {
  /** 召回参数 */
  recall: KnowledgeRecallSettings;
  /** 回写设置 */
  writeback: KnowledgeWritebackSettings;
}

/**
 * 读取归一后的知识库设置视图（召回 + 回写）
 * @returns 设置视图
 */
export function readKnowledgeSettingsView(): KnowledgeSettingsView {
  const raw = readKnowledgeSettingsRootSnapshot();
  return {
    recall: resolveKnowledgeRecallSettings(raw),
    writeback: resolveKnowledgeWritebackSettings(raw),
  };
}

/**
 * 校验并写入知识库设置补丁（平铺点分键持久化到 IDE 设置根快照）
 * @param patch 设置补丁
 * @returns 写入后归一设置视图
 * @throws 字段类型非法时抛出中文错误
 */
export function persistKnowledgeSettingsPatch(
  patch: KnowledgeSettingsPatchInput,
): KnowledgeSettingsView {
  // info 逐字段校验类型
  if (patch.autoRecallLimit !== undefined) {
    if (typeof patch.autoRecallLimit !== 'number' || !Number.isFinite(patch.autoRecallLimit)) {
      throw new Error('自动召回条数必须为数字');
    }
  }
  if (patch.autoRecallMinScore !== undefined) {
    if (typeof patch.autoRecallMinScore !== 'number' || !Number.isFinite(patch.autoRecallMinScore)) {
      throw new Error('最低相关性必须为数字');
    }
  }
  if (patch.recallMaxChars !== undefined) {
    if (typeof patch.recallMaxChars !== 'number' || !Number.isFinite(patch.recallMaxChars)) {
      throw new Error('召回字符预算必须为数字');
    }
  }
  if (
    patch.writebackPolicy !== undefined &&
    patch.writebackPolicy !== 'conservative' &&
    patch.writebackPolicy !== 'proactive'
  ) {
    throw new Error('回写策略非法');
  }
  if (
    patch.writebackModelMode !== undefined &&
    patch.writebackModelMode !== 'base-first' &&
    patch.writebackModelMode !== 'session-only'
  ) {
    throw new Error('回写模型模式非法');
  }
  const store = getIdeYunaSettingsStore();
  const currentRaw = store.get(StoreStorageKey.IdeYunaSettingsStore);
  const current: Record<string, unknown> =
    currentRaw && typeof currentRaw === 'object' && !Array.isArray(currentRaw)
      ? (currentRaw as Record<string, unknown>)
      : {};
  // info 合并后按核心归一函数得到规范值
  const merged: Record<string, unknown> = {
    ...current,
    ...(patch.autoRecallLimit !== undefined ? { 'knowledge.autoRecallLimit': patch.autoRecallLimit } : {}),
    ...(patch.autoRecallMinScore !== undefined ? { 'knowledge.autoRecallMinScore': patch.autoRecallMinScore } : {}),
    ...(patch.recallMaxChars !== undefined ? { 'knowledge.recallMaxChars': patch.recallMaxChars } : {}),
    ...(patch.writebackPolicy !== undefined ? { 'knowledge.writebackPolicy': patch.writebackPolicy } : {}),
    ...(patch.writebackModelMode !== undefined ? { 'knowledge.writebackModelMode': patch.writebackModelMode } : {}),
  };
  const recall = resolveKnowledgeRecallSettings(merged);
  const writeback = resolveKnowledgeWritebackSettings(merged);
  const next: Record<string, unknown> = {
    ...merged,
    'knowledge.autoRecallLimit': recall.autoRecallLimit,
    'knowledge.autoRecallMinScore': recall.autoRecallMinScore,
    'knowledge.recallMaxChars': recall.recallMaxChars,
    'knowledge.writebackPolicy': writeback.writebackPolicy,
    'knowledge.writebackModelMode': writeback.writebackModelMode,
  };
  store.set(StoreStorageKey.IdeYunaSettingsStore, next);
  return { recall, writeback };
}
