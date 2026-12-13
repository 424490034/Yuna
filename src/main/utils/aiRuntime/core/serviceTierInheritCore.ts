/**
 * 子调用 / 顾问服务等级继承：单值设置按目标模型族解析并组装 providerOptions。
 *
 * 口径：
 * - inherit 直接沿用主代理当前按族选择；
 * - 具体等级广播到所有族并按目标族钳制；
 * - none / 未设置不写字段；
 * - 目标协议无族控制面时不产出 providerOptions。
 */

import type { ProviderOptions } from '@ai-sdk/provider-utils';

import {
  isServiceTierInheritSettingValue,
  type ServiceTierByFamily,
  type ServiceTierFamily,
  type ServiceTierInheritSettingValue,
} from './serviceTierTypes';
import {
  resolveModelServiceTier,
  resolveServiceTierFamilyFromProtocol,
  resolveSubagentServiceTier,
  type ServiceTierOmitReason,
} from './serviceTierCore';
import { buildServiceTierProviderOptions } from './serviceTierSettingsCore';
import type { ModelSpeed } from './serviceTierSpeedCore';

/** 继承解析入参 */
export interface InheritedServiceTierInput {
  /** 当前请求 API 协议 */
  apiProtocol: string;
  /** 子调用 / 顾问服务等级设置（非法值按 inherit 处理） */
  setting: unknown;
  /** 主代理当前按族选择 */
  inherited: ServiceTierByFamily;
  /** 端点声明的可选等级（可选） */
  advertisedTiers?: readonly string[];
  /** 目标模型选择器携带的速度后缀（存在时覆盖设置档位并做 ultrafast→priority 降级） */
  modelSpeed?: ModelSpeed;
}

/** 继承解析结论 */
export interface InheritedServiceTierResult {
  /** 最终写入请求的 providerOptions */
  providerOptions?: ProviderOptions;
  /** 目标供应商族 */
  family?: ServiceTierFamily;
  /** 解析后的按族映射（可观察） */
  tierByFamily: ServiceTierByFamily;
  /** 未写字段原因 */
  omittedReason?: ServiceTierOmitReason;
  /** 是否发生降级 */
  degraded: boolean;
}

/**
 * 把单值服务等级设置解析为目标模型族的 providerOptions。
 * @param input 协议、设置、继承来源与端点声明
 * @returns 继承解析结论
 */
export function buildInheritedServiceTierProviderOptions(
  input: InheritedServiceTierInput,
): InheritedServiceTierResult {
  const family = resolveServiceTierFamilyFromProtocol(input.apiProtocol);
  if (!family) {
    return { tierByFamily: {}, degraded: false };
  }
  const setting: ServiceTierInheritSettingValue = isServiceTierInheritSettingValue(input.setting)
    ? input.setting
    : 'inherit';
  const tierByFamily = resolveSubagentServiceTier(setting, input.inherited);
  const requested = resolveModelServiceTier(tierByFamily, family);
  const built = buildServiceTierProviderOptions({
    apiProtocol: input.apiProtocol,
    rawSettings: requested ? { [family]: requested } : {},
    ...(input.advertisedTiers !== undefined ? { advertisedTiers: input.advertisedTiers } : {}),
    ...(input.modelSpeed ? { modelSpeed: input.modelSpeed } : {}),
  });
  return {
    ...(built.providerOptions ? { providerOptions: built.providerOptions } : {}),
    family,
    tierByFamily,
    ...(built.omittedReason ? { omittedReason: built.omittedReason } : {}),
    degraded: built.degraded,
  };
}

/**
 * 读取子调用 / 顾问单值设置，非法值回落为 inherit。
 * @param value 原始设置值
 * @returns 合法设置值
 */
export function readInheritSetting(value: unknown): ServiceTierInheritSettingValue {
  return isServiceTierInheritSettingValue(value) ? value : 'inherit';
}
