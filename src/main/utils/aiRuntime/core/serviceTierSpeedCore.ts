/**
 * 模型速度选择器纯核心。
 * 把 `:fast/:ultrafast/:slow/:std` 后缀解析为服务等级设置，
 * 并按目标模型实际能力（供应商族、ultrafast 声明、端点声明）判定可用速度；
 * 对只实现 priority 的模型把 ultrafast 选择降级为 fast（priority）。
 * 无 IO / 无事件，便于单测。
 */

import { supportedModelSpeedIds } from '../../../../shared/ai/modelSpeedCapability';
import {
  isServiceTierForFamily,
  serviceTierSettingToTier,
  type ServiceTier,
  type ServiceTierFamily,
  type ServiceTierInheritSettingValue,
} from './serviceTierTypes';

/** 速度后缀取值（含 std 清空档） */
export const MODEL_SPEEDS = ['fast', 'ultrafast', 'slow', 'std'] as const;

/** 速度后缀类型 */
export type ModelSpeed = (typeof MODEL_SPEEDS)[number];

/** 速度对应服务等级设置：fast=priority、ultrafast、slow=flex、std=none */
export const MODEL_SPEED_TIERS: Readonly<Record<ModelSpeed, ServiceTierInheritSettingValue>> = {
  fast: 'priority',
  ultrafast: 'ultrafast',
  slow: 'flex',
  std: 'none',
};

/** 速度判定所需模型能力（缺省字段表示未知） */
export interface ModelSpeedCapability {
  /** 供应商族（无服务等级控制面时缺省） */
  family?: ServiceTierFamily;
  /** 模型是否声明支持最低延迟档（缺省未知） */
  modelSupportsUltrafast?: boolean;
  /** 端点 / 模型声明的可选等级（缺省未知；空数组视为未上报） */
  advertisedTiers?: readonly string[];
}

/** 解析 `:<speed>` 段：精确匹配，或两字符以上无歧义前缀 */
export function parseModelSpeed(value: string): ModelSpeed | undefined {
  const trimmed = value.trim();
  const exact = MODEL_SPEEDS.find((speed) => speed === trimmed);
  if (exact || trimmed.length < 2) return exact;
  const matches = MODEL_SPEEDS.filter((speed) => speed.startsWith(trimmed));
  return matches.length === 1 ? matches[0] : undefined;
}

/** 速度后缀拆分结论（无后缀时 base 为原串） */
export interface SplitModelSpeedResult {
  /** 剥离速度后缀后的基础模型选择器 */
  base: string;
  /** 解析出的速度后缀（缺省表示无后缀） */
  speed?: ModelSpeed;
}

/**
 * 从模型选择器尾部拆分 `:<speed>` 后缀（`opus:fast` → base `opus`、speed `fast`）。
 * 复用 {@link parseModelSpeed} 的归一化；传入 isKnownBase 时仅当基础选择器命中才剥离，
 * 避免把含冒号的字面条目 id 误判为速度后缀。无后缀时 base 原样返回、speed 缺省。
 */
export function splitModelSpeedSelector(
  selector: string,
  isKnownBase?: (base: string) => boolean,
): SplitModelSpeedResult {
  const trimmed = selector.trim();
  const index = trimmed.lastIndexOf(':');
  if (index <= 0) return { base: selector };
  const speed = parseModelSpeed(trimmed.slice(index + 1));
  if (!speed) return { base: selector };
  const base = trimmed.slice(0, index);
  if (isKnownBase && !isKnownBase(base)) return { base: selector };
  return { base, speed };
}

/** 端点 / 模型是否实现 ultrafast（声明缺失按支持处理） */
function shouldSendUltrafast(capability: ModelSpeedCapability): boolean {
  const advertised = capability.advertisedTiers;
  if (advertised !== undefined && advertised.length > 0) {
    return advertised.includes('ultrafast');
  }
  return capability.modelSupportsUltrafast !== false;
}

/** 模型族是否实现 priority（三族均实现快档） */
function realizesPriority(capability: ModelSpeedCapability): boolean {
  return isServiceTierForFamily(capability.family ?? '', 'priority');
}

/**
 * 设置某速度所需等级是否会改变实际发送：
 * 需要族控制面；具体等级需族实现；ultrafast 亦在仅实现 priority 回退时通过。
 */
export function realizesServiceTierSetting(
  setting: ServiceTierInheritSettingValue,
  capability: ModelSpeedCapability,
): boolean {
  const family = capability.family;
  if (!family) return false;
  const tier = serviceTierSettingToTier(setting);
  if (!tier) return true;
  if (!isServiceTierForFamily(family, tier)) return false;
  if (tier === 'priority') return realizesPriority(capability);
  if (tier === 'ultrafast') return shouldSendUltrafast(capability) || realizesPriority(capability);
  return true;
}

/** 模型实际可用的速度，按后缀补全顺序返回（族基线来自共享能力投影） */
export function supportedModelSpeeds(capability: ModelSpeedCapability): ModelSpeed[] {
  const baseline = supportedModelSpeedIds(capability.family);
  if (!baseline) {
    return [];
  }
  return MODEL_SPEEDS.filter(
    (speed) =>
      baseline.includes(speed) && realizesServiceTierSetting(MODEL_SPEED_TIERS[speed], capability),
  );
}

/** 模型无法运行某速度的原因，可用时返回 undefined */
export function modelSpeedError(
  capability: ModelSpeedCapability,
  speed: ModelSpeed,
): string | undefined {
  if (supportedModelSpeeds(capability).includes(speed)) return undefined;
  return `当前模型不支持 ${speed} 速度`;
}

/** 速度解析结论 */
export interface ResolvedModelSpeedTier {
  /** 速度对应设置值 */
  setting: ServiceTierInheritSettingValue;
  /** 最终写入等级（none / 不支持时缺省） */
  tier?: ServiceTier;
  /** 是否因仅实现 priority 从 ultrafast 降级为 fast */
  downgraded: boolean;
}

/**
 * 把速度解析为目标模型可写入的服务等级：
 * 不支持时返回空结论；ultrafast 在仅实现 priority 时降级为 priority。
 */
export function resolveModelSpeedTier(
  capability: ModelSpeedCapability,
  speed: ModelSpeed,
): ResolvedModelSpeedTier {
  const setting = MODEL_SPEED_TIERS[speed];
  if (!realizesServiceTierSetting(setting, capability)) {
    return { setting, downgraded: false };
  }
  if (setting === 'ultrafast' && !shouldSendUltrafast(capability)) {
    return { setting, tier: 'priority', downgraded: true };
  }
  return { setting, tier: serviceTierSettingToTier(setting), downgraded: false };
}
