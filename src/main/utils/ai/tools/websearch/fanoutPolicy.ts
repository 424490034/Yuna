/**
 * 扇出请求量策略
 * 限制单关键词参与扇出的候选源数量，避免请求量随候选链线性放大
 */

// 单关键词默认参与扇出的候选源上限
export const DEFAULT_FANOUT_MAX_PROVIDERS = 3;

// 候选源上限的硬性天花板
const MAX_FANOUT_PROVIDERS_LIMIT = 32;

// 规范化候选源上限（非法值回退默认，合法值取整并钳制上限）
export function normalizeFanoutMaxProviders(value?: number): number {
  if (value === undefined || !Number.isFinite(value) || value < 1) {
    return DEFAULT_FANOUT_MAX_PROVIDERS;
  }
  return Math.min(MAX_FANOUT_PROVIDERS_LIMIT, Math.floor(value));
}

// 截取候选源计划（显式源不限制，自动扇出按上限收敛）
export function limitCandidatePlan(plan: readonly string[], maxProviders: number | undefined): readonly string[] {
  if (maxProviders === undefined) return plan;
  return plan.slice(0, maxProviders);
}
