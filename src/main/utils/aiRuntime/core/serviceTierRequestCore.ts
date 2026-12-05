/**
 * 服务等级请求级决策与成本提示纯核心。
 * 负责按供应商族判定请求值可否写入，端点未声明时降级为省略，
 * 并给出成本倍率与优选请求计数等可观测信息。无 IO / 无事件，便于单测。
 */

import {
  isServiceTierForFamily,
  serviceTierSettingToTier,
  type ServiceTier,
  type ServiceTierFamily,
} from './serviceTierTypes';

/** 等级对应成本倍率（flex 半价、priority 两倍、ultrafast 六倍，其余常规价） */
export function serviceTierCostMultiplier(tier: ServiceTier | undefined): number {
  switch (tier) {
    case 'flex':
      return 0.5;
    case 'priority':
      return 2;
    case 'ultrafast':
      return 6;
    default:
      return 1;
  }
}

/** 目录成本倍率来源（模型/目录声明覆盖 API 默认） */
export interface ServiceTierCostSource {
  /** 按档位覆盖的成本倍率 */
  overrides?: Partial<Record<'flex' | 'priority' | 'ultrafast', number>>;
}

/** 读取合法档位覆盖倍率（仅 flex/priority/ultrafast 且非负有限值） */
function readTierCostOverride(
  tier: ServiceTier,
  source: ServiceTierCostSource | undefined,
): number | undefined {
  if (!source?.overrides) {
    return undefined;
  }
  if (tier !== 'flex' && tier !== 'priority' && tier !== 'ultrafast') {
    return undefined;
  }
  const value = source.overrides[tier];
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return undefined;
  }
  return value;
}

/**
 * 等级对应成本倍率（目录覆盖优先，缺省回退 API 默认倍率）
 *
 * @param tier 服务等级
 * @param source 目录成本来源
 * @returns 成本倍率
 */
export function serviceTierCostMultiplierWithSource(
  tier: ServiceTier | undefined,
  source?: ServiceTierCostSource,
): number {
  if (!tier) {
    return 1;
  }
  return readTierCostOverride(tier, source) ?? serviceTierCostMultiplier(tier);
}

/** 等级对应优选请求计数（priority / ultrafast 各记一次） */
export function countPremiumServiceTierRequests(tier: ServiceTier | undefined): number {
  return tier === 'priority' || tier === 'ultrafast' ? 1 : 0;
}

/** 成本提示（展示倍率与优选请求信息） */
export interface ServiceTierCostHint {
  /** 相对常规价格的倍率 */
  multiplier: number;
  /** 单次请求优选计数 */
  premiumRequests: number;
  /** 中文提示 */
  label: string;
}

/**
 * 生成服务等级成本提示
 *
 * @param tier 服务等级
 * @param source 目录成本来源（覆盖优先）
 * @returns 成本提示
 */
export function serviceTierCostHint(
  tier: ServiceTier | undefined,
  source?: ServiceTierCostSource,
): ServiceTierCostHint {
  const multiplier = serviceTierCostMultiplierWithSource(tier, source);
  const premiumRequests = countPremiumServiceTierRequests(tier);
  let label = '标准计费';
  if (tier === 'flex') label = `成本约 ${multiplier} 倍，延迟可能升高`;
  else if (tier === 'priority') label = `成本约 ${multiplier} 倍，优先处理`;
  else if (tier === 'ultrafast') label = `成本约 ${multiplier} 倍，最低延迟`;
  else if (tier === 'auto') label = '按供应商默认等级';
  return { multiplier, premiumRequests, label };
}

/** 请求级降级原因 */
export type ServiceTierOmitReason =
  | 'none'
  | 'inherit'
  | 'auto'
  | 'family-unsupported'
  | 'not-advertised';

/** 请求级服务等级决策（tier 缺省表示不写字段） */
export interface ServiceTierRequestDecision {
  tier?: ServiceTier;
  omittedReason?: ServiceTierOmitReason;
  /** 请求值不可用而降级（未写字段） */
  degraded: boolean;
  costMultiplier: number;
  premiumRequests: number;
}

/** 请求级决策入参 */
export interface ServiceTierRequestInput {
  family: ServiceTierFamily;
  requested?: unknown;
  /** 端点/模型声明的可用等级（缺省未知；空数组视为未上报） */
  advertisedTiers?: readonly string[];
  /** 模型是否声明支持最低延迟档（缺省未知） */
  modelSupportsUltrafast?: boolean;
  /** 目录声明的成本倍率覆盖（缺省按 API 默认） */
  serviceTierCost?: ServiceTierCostSource['overrides'];
}

/** 构造省略字段的决策 */
function omitDecision(
  reason: ServiceTierOmitReason,
  degraded: boolean,
): ServiceTierRequestDecision {
  return {
    omittedReason: reason,
    degraded,
    costMultiplier: 1,
    premiumRequests: 0,
  };
}

/**
 * 请求级服务等级解析：
 * - 未设置 / none / inherit 直接省略；
 * - auto 由供应商默认决定，同样省略；
 * - 族不支持或端点未声明 ultrafast 时降级为省略（供应商默认档），标记 degraded；
 * - 其余返回最终等级并附带成本提示数据。
 */
export function resolveServiceTierForRequest(
  input: ServiceTierRequestInput,
): ServiceTierRequestDecision {
  const raw = typeof input.requested === 'string' ? input.requested.trim() : '';
  if (raw === '' || raw === 'none') return omitDecision('none', false);
  if (raw === 'inherit') return omitDecision('inherit', false);
  const tier = serviceTierSettingToTier(raw);
  if (!tier) return omitDecision('none', false);
  if (tier === 'auto') return omitDecision('auto', false);
  if (!isServiceTierForFamily(input.family, tier)) {
    return omitDecision('family-unsupported', true);
  }
  if (input.family === 'openai' && tier === 'ultrafast') {
    const advertised = input.advertisedTiers;
    if (
      advertised !== undefined &&
      advertised.length > 0 &&
      !advertised.includes('ultrafast')
    ) {
      return omitDecision('not-advertised', true);
    }
    if (advertised === undefined && input.modelSupportsUltrafast === false) {
      return omitDecision('not-advertised', true);
    }
  }
  return {
    tier,
    degraded: false,
    costMultiplier: serviceTierCostMultiplierWithSource(tier, {
      overrides: input.serviceTierCost,
    }),
    premiumRequests: countPremiumServiceTierRequests(tier),
  };
}
