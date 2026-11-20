/**
 * modelPromptCore — 每模型提示模板与委派档位的纯解析核（不做 IO）。
 *
 * 配置形状：
 * - modelPromptTemplates: { 「模型子串」: 「提示词目录 key」 }
 * - modelDelegationTiers: { 「模型子串」: eager | balanced | restrained | gated }
 *
 * 匹配规则：大小写不敏感的模型串子串匹配，最长模式优先，同长按配置顺序。
 * 回退规则：未命中或配置非法时一律回退默认提示 / 全局委派档位。
 */

import type { AgentDelegationBias } from './agentBehaviorCore';

/** 模型委派档位（与 agentBehavior 档位同一取值域） */
export type ModelDelegationTier = AgentDelegationBias;

/** 模型子串 → 提示词目录 key */
export type ModelPromptTemplateMap = Record<string, string>;

/** 模型子串 → 委派档位 */
export type ModelDelegationTierMap = Record<string, ModelDelegationTier>;

/** 一条命中的模型模式与对应值 */
export interface ModelPatternMatch<TValue> {
  /** 归一后的模式（已裁剪首尾空白） */
  pattern: string;
  /** 模式对应的配置值 */
  value: TValue;
}

/** 键值记录判定（排除数组与 null） */
function isRecordLike(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 是否为合法委派档位 */
export function isModelDelegationTier(value: unknown): value is ModelDelegationTier {
  return value === 'eager' || value === 'balanced' || value === 'restrained' || value === 'gated';
}

/**
 * 按模型串做大小写不敏感子串匹配，返回最长命中模式。
 * 同长度保留配置中先出现者；空模型、空模式与无命中均返回 null。
 * @param patterns 模式到值的映射，保持配置顺序
 * @param model 模型串（通常为 provider/modelId）
 */
export function matchLongestModelPattern<TValue>(
  patterns: Readonly<Record<string, TValue>>,
  model: string | undefined,
): ModelPatternMatch<TValue> | null {
  if (!model) {
    return null;
  }
  const modelLower = model.toLowerCase();
  let best: ModelPatternMatch<TValue> | null = null;
  for (const rawPattern of Object.keys(patterns)) {
    const pattern = rawPattern.trim();
    if (!pattern || !modelLower.includes(pattern.toLowerCase())) {
      continue;
    }
    if (best === null || pattern.length > best.pattern.length) {
      best = { pattern, value: patterns[rawPattern] };
    }
  }
  return best;
}

/**
 * 归一提示模板映射：丢弃空模式、非字符串值与空 key，并裁剪首尾空白。
 * @param raw 设置中的原始值
 */
export function normalizeModelPromptTemplateMap(raw: unknown): ModelPromptTemplateMap {
  if (!isRecordLike(raw)) {
    return {};
  }
  const out: ModelPromptTemplateMap = {};
  for (const [rawPattern, rawKey] of Object.entries(raw)) {
    const pattern = rawPattern.trim();
    const key = typeof rawKey === 'string' ? rawKey.trim() : '';
    if (pattern && key) {
      out[pattern] = key;
    }
  }
  return out;
}

/**
 * 归一委派档位映射：丢弃空模式与非法档位。
 * @param raw 设置中的原始值
 */
export function normalizeModelDelegationTierMap(raw: unknown): ModelDelegationTierMap {
  if (!isRecordLike(raw)) {
    return {};
  }
  const out: ModelDelegationTierMap = {};
  for (const [rawPattern, rawTier] of Object.entries(raw)) {
    const pattern = rawPattern.trim();
    if (pattern && isModelDelegationTier(rawTier)) {
      out[pattern] = rawTier;
    }
  }
  return out;
}

/**
 * 将命中的模型委派档位覆盖到行为配置（persona/全局档位）。
 * @param config 原始行为配置
 * @param tier 模型轴命中档位；未命中传 null/undefined 时原样返回
 */
export function applyModelDelegationTier<T extends { delegationBias: ModelDelegationTier }>(
  config: T,
  tier: ModelDelegationTier | null | undefined,
): T {
  return tier ? { ...config, delegationBias: tier } : config;
}

/** 模型委派档位解析结果 */
export interface ResolvedModelDelegationTier {
  /** 生效档位 */
  tier: ModelDelegationTier;
  /** 命中的模型模式；回退时为 null */
  pattern: string | null;
}

/**
 * 解析模型生效委派档位：命中模型配置优先，否则回退全局档位。
 * @param input 档位映射、模型串与全局回退档位
 */
export function resolveModelDelegationTier(input: {
  tiers: Readonly<Record<string, unknown>> | undefined;
  model: string | undefined;
  fallback: ModelDelegationTier;
}): ResolvedModelDelegationTier {
  const match = input.tiers ? matchLongestModelPattern(input.tiers, input.model) : null;
  if (match && isModelDelegationTier(match.value)) {
    return { tier: match.value, pattern: match.pattern };
  }
  return { tier: input.fallback, pattern: null };
}

/** 模型模板解析结果 */
export interface ResolvedModelPromptTemplate {
  /** 生效文本 */
  text: string;
  /** 命中的模型模式；回退时为 null */
  pattern: string | null;
  /** 命中的提示词目录 key；回退时为 null */
  key: string | null;
  /** 来源：模型模板或默认提示 */
  source: 'model-template' | 'default';
}

/** 模板文本是否可用（非空才覆盖默认） */
function isUsableTemplateText(text: string): boolean {
  return text.trim().length > 0;
}

/**
 * 解析模型生效提示模板：模型命中且模板文本可用时覆盖默认，否则回退默认。
 * 显式默认覆盖（如用户对基础提示的覆盖）优先于模型模板。
 * @param input 模板映射、模型串、默认文本、key 解析器与显式覆盖标记
 */
export function resolveModelPromptTemplate(input: {
  templates: Readonly<Record<string, string>> | undefined;
  model: string | undefined;
  defaultText: string;
  resolveText: (key: string) => string | null;
  explicitDefaultOverride?: boolean;
}): ResolvedModelPromptTemplate {
  const fallback: ResolvedModelPromptTemplate = {
    text: input.defaultText,
    pattern: null,
    key: null,
    source: 'default',
  };
  if (input.explicitDefaultOverride) {
    return fallback;
  }
  const match = input.templates ? matchLongestModelPattern(input.templates, input.model) : null;
  if (!match) {
    return fallback;
  }
  // info 懒加载：仅解析命中的模板 key；解析抛错按坏模板处理，回退默认提示不阻断对话
  let text: string | null;
  try {
    text = input.resolveText(match.value);
  } catch {
    return fallback;
  }
  if (text === null || !isUsableTemplateText(text)) {
    return fallback;
  }
  return { text, pattern: match.pattern, key: match.value, source: 'model-template' };
}

/** 每模型提示模板与委派档位配置 */
export interface ModelPromptSettings {
  /** 模型子串 → 提示词目录 key */
  templates: ModelPromptTemplateMap;
  /** 模型子串 → 委派档位 */
  tiers: ModelDelegationTierMap;
}

/**
 * 解析每模型配置切片：形状非法或字段缺失时返回空映射（零覆盖，默认提示不变）。
 * @param raw 设置快照中的原始值
 */
export function parseModelPromptSettings(raw: unknown): ModelPromptSettings {
  const rec = isRecordLike(raw) ? raw : {};
  // info 优先读取 agent 子域，兼容历史 agentCustomization 与早期顶层字段
  const agent = isRecordLike(rec.agent)
    ? rec.agent
    : isRecordLike(rec.agentCustomization)
      ? rec.agentCustomization
      : {};
  const pick = (key: string): unknown => (agent[key] !== undefined ? agent[key] : rec[key]);
  return {
    templates: normalizeModelPromptTemplateMap(pick('modelPromptTemplates')),
    tiers: normalizeModelDelegationTierMap(pick('modelDelegationTiers')),
  };
}

/** 模型提示/委派缓存指纹字段 */
export interface ModelPromptFingerprintInput {
  /** 命中的模板模式 */
  templatePattern?: string | null;
  /** 命中的模板 key */
  templateKey?: string | null;
  /** 命中的委派模式 */
  delegationPattern?: string | null;
  /** 命中的委派档位 */
  delegationTier?: string | null;
}

/**
 * 构建模型提示配置的缓存指纹：只反映实际生效的模板/档位规则。
 * 未命中任何规则时指纹恒定，保证默认提示与无关模型的配置变更不影响缓存前缀。
 * @param input 指纹字段
 */
export function buildModelPromptFingerprint(input: ModelPromptFingerprintInput): string {
  return [
    input.templatePattern ?? '',
    input.templateKey ?? '',
    input.delegationPattern ?? '',
    input.delegationTier ?? '',
  ].join('\u0001');
}
