/**
 * 服务等级设置读取与请求 providerOptions 组装。
 * 从 agent.serviceTier 记录归一按族映射，按当前 API 协议族解析最终等级，
 * 仅 OpenAI 族写入 Responses 请求可消费的 providerOptions.openai.serviceTier；
 * 其余族保留解析结果供后续协议接线。降级原因与成本提示供可观测使用。
 */

import type { ProviderOptions } from '@ai-sdk/provider-utils';
import {
  coerceServiceTierByFamily,
  resolveModelServiceTier,
  resolveServiceTierFamilyFromProtocol,
  resolveServiceTierForRequest,
  serviceTierCostHint,
  type ServiceTierFamily,
  type ServiceTierOmitReason,
} from './serviceTierCore';
import type { ModelSpeed } from './serviceTierSpeedCore';

/** providerOptions 组装入参 */
export interface BuildServiceTierProviderOptionsInput {
  /** 当前请求的 API 协议 */
  apiProtocol: string;
  /** agent.serviceTier 原始设置值（标量或按族对象） */
  rawSettings: unknown;
  /** 端点/模型声明的可用等级（可选） */
  advertisedTiers?: readonly string[];
  /** 模型是否声明支持最低延迟档（可选） */
  modelSupportsUltrafast?: boolean;
  /** 模型选择器携带的速度后缀（存在时覆盖设置档位并做 ultrafast→priority 降级） */
  modelSpeed?: ModelSpeed;
}

/** providerOptions 组装结果 */
export interface ServiceTierProviderOptionsResult {
  /** 写入请求的 providerOptions（仅 OpenAI 族当前有 wire 消费位） */
  providerOptions?: ProviderOptions;
  /** 命中的供应商族 */
  family?: ServiceTierFamily;
  /** 未写字段的原因（可观测） */
  omittedReason?: ServiceTierOmitReason;
  /** 请求值不可用而降级 */
  degraded: boolean;
  /** 成本提示文案（可观测） */
  costHint?: string;
}

/**
 * 解析服务等级设置并组装 providerOptions。
 * 无族或无有效等级时返回空结果；降级仅标记，不影响默认请求行为。
 */
export function buildServiceTierProviderOptions(
  input: BuildServiceTierProviderOptionsInput,
): ServiceTierProviderOptionsResult {
  const family = resolveServiceTierFamilyFromProtocol(input.apiProtocol);
  if (!family) return { degraded: false };
  const tierByFamily = coerceServiceTierByFamily(input.rawSettings) ?? {};
  const requested = resolveModelServiceTier(tierByFamily, family);
  const decision = resolveServiceTierForRequest({
    family,
    requested,
    ...(input.advertisedTiers !== undefined
      ? { advertisedTiers: input.advertisedTiers }
      : {}),
    ...(input.modelSupportsUltrafast !== undefined
      ? { modelSupportsUltrafast: input.modelSupportsUltrafast }
      : {}),
    ...(input.modelSpeed ? { modelSpeed: input.modelSpeed } : {}),
  });
  if (!decision.tier) {
    return {
      family,
      omittedReason: decision.omittedReason,
      degraded: decision.degraded,
    };
  }
  const costHint = serviceTierCostHint(decision.tier).label;
  // info 其余族的 wire 字段尚待各自协议接线，这里只保留解析结果
  if (family !== 'openai') {
    return { family, degraded: false, costHint };
  }
  return {
    family,
    providerOptions: { openai: { serviceTier: decision.tier } },
    degraded: false,
    costHint,
  };
}

/**
 * 合并两份 providerOptions：同名供应商组内字段浅合并，
 * 后者覆盖前者同名字段（服务等级不覆盖 thinking 等其他字段）。
 */
export function mergeProviderOptions(
  base: ProviderOptions | undefined,
  extra: ProviderOptions | undefined,
): ProviderOptions | undefined {
  if (!base) return extra;
  if (!extra) return base;
  const merged: Record<string, Record<string, unknown>> = {};
  for (const [group, value] of Object.entries(base)) {
    merged[group] = { ...(value as Record<string, unknown>) };
  }
  for (const [group, value] of Object.entries(extra)) {
    merged[group] = {
      ...(merged[group] ?? {}),
      ...(value as Record<string, unknown>),
    };
  }
  return merged as ProviderOptions;
}
