/**
 * 供应商服务等级（service tier）按族装配与解析纯核心。
 * 负责设置值归一、族内钳制、子代理 inherit 解析、模型族取值与
 * 旧标量迁移；请求级降级与成本提示见 serviceTierRequestCore。
 * 无 IO / 无事件，便于单测；调用方按族取最终等级写入对应字段。
 */

import {
  isServiceTierFamily,
  isServiceTierForFamily,
  serviceTierSettingToTier,
  type ServiceTier,
  type ServiceTierByFamily,
  type ServiceTierFamily,
  type ServiceTierSetting,
} from './serviceTierTypes';

// info 类型与族取值门面：既有调用方沿用 serviceTierCore 路径
export type {
  ServiceTierFamily,
  ServiceTier,
  ServiceTierSetting,
  ServiceTierByFamily,
  ServiceTierOpenAISettingValue,
  ServiceTierAnthropicSettingValue,
  ServiceTierGoogleSettingValue,
  ServiceTierInheritSettingValue,
} from './serviceTierTypes';
export {
  SERVICE_TIER_OPENAI_VALUES,
  SERVICE_TIER_ANTHROPIC_VALUES,
  SERVICE_TIER_GOOGLE_VALUES,
  SERVICE_TIER_INHERIT_VALUES,
  isServiceTierFamily,
  isServiceTierForFamily,
  isServiceTierInheritSettingValue,
  serviceTierSettingToTier,
} from './serviceTierTypes';
// info 请求级决策与成本提示门面：保持单一导入路径
export type {
  ServiceTierCostHint,
  ServiceTierCostSource,
  ServiceTierOmitReason,
  ServiceTierRequestDecision,
  ServiceTierRequestInput,
} from './serviceTierRequestCore';
export {
  serviceTierCostMultiplier,
  serviceTierCostMultiplierWithSource,
  countPremiumServiceTierRequests,
  serviceTierCostHint,
  resolveServiceTierForRequest,
} from './serviceTierRequestCore';

/** 由三族设置值组装按族映射（非法族值跳过） */
export function buildServiceTierByFamily(input: {
  openai?: unknown;
  anthropic?: unknown;
  google?: unknown;
}): ServiceTierByFamily {
  const out: ServiceTierByFamily = {};
  for (const family of ['openai', 'anthropic', 'google'] as const) {
    const tier = serviceTierSettingToTier(input[family]);
    if (tier && isServiceTierForFamily(family, tier)) {
      out[family] = tier;
    }
  }
  return out;
}

/**
 * 把单一等级广播到所有族并按族钳制：
 * OpenAI 接受全部等级，Anthropic 仅 priority，Google 仅 flex/priority。
 */
export function serviceTierForAllFamilies(tier: ServiceTier | undefined): ServiceTierByFamily {
  if (!tier) return {};
  const out: ServiceTierByFamily = { openai: tier };
  if (tier === 'priority') out.anthropic = 'priority';
  if (tier === 'flex' || tier === 'priority') out.google = tier;
  return out;
}

/**
 * 子代理/顾问设置解析：inherit 直接沿用主代理实时按族映射；
 * 具体等级广播到各族并钳制；none / 非法值返回空映射。
 */
export function resolveSubagentServiceTier(
  setting: unknown,
  inherited: ServiceTierByFamily,
): ServiceTierByFamily {
  if (setting === 'inherit') return inherited;
  return serviceTierForAllFamilies(serviceTierSettingToTier(setting));
}

/** 按模型所属族从映射取等级（无族或无值返回 undefined） */
export function resolveModelServiceTier(
  tierByFamily: ServiceTierByFamily | undefined,
  family: ServiceTierFamily | undefined,
): ServiceTier | undefined {
  if (!tierByFamily || !family) return undefined;
  return tierByFamily[family];
}

/**
 * 按 agent 精确覆盖解析：inherit 沿用继承映射；
 * 具体等级只落到目标模型所属族，避免跨族携带；不合法或不支持时返回空映射。
 */
export function resolveAgentServiceTierOverride(
  setting: ServiceTierSetting,
  family: ServiceTierFamily | undefined,
  inherited: ServiceTierByFamily,
): ServiceTierByFamily {
  if (setting === 'inherit') return inherited;
  const tier = serviceTierSettingToTier(setting);
  if (!tier || !family || !isServiceTierForFamily(family, tier)) return {};
  return { [family]: tier };
}

/** 历史标量别名：仅设置 OpenAI 族 / 仅设置 Anthropic 族 / 全部族 priority */
function coerceLegacyScalar(value: string): ServiceTierByFamily | undefined {
  if (value === 'openai-only') return { openai: 'priority' };
  if (value === 'claude-only') return { anthropic: 'priority' };
  const tier = serviceTierSettingToTier(value);
  if (!tier) return undefined;
  return serviceTierForAllFamilies(tier);
}

/** 把旧标量或按族对象归一为按族映射（无效条目丢弃，全空返回 undefined） */
export function coerceServiceTierByFamily(value: unknown): ServiceTierByFamily | undefined {
  if (value === null || value === undefined) return undefined;
  if (typeof value === 'string') {
    return coerceLegacyScalar(value.trim());
  }
  if (typeof value !== 'object' || Array.isArray(value)) return undefined;
  const out: ServiceTierByFamily = {};
  for (const [family, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!isServiceTierFamily(family)) continue;
    const tier = serviceTierSettingToTier(raw);
    if (tier && isServiceTierForFamily(family, tier)) {
      out[family] = tier;
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** 按 API 协议判定服务等级供应商族（无控制面返回 undefined） */
export function resolveServiceTierFamilyFromProtocol(
  apiProtocol: string,
): ServiceTierFamily | undefined {
  if (apiProtocol === 'openai-completions' || apiProtocol === 'openai-responses') {
    return 'openai';
  }
  if (apiProtocol === 'anthropic-messages') return 'anthropic';
  if (apiProtocol === 'google-gemini') return 'google';
  return undefined;
}
