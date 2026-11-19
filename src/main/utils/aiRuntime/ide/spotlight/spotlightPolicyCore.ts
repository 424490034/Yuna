/**
 * Spotlight 本地策略核心：默认关闭、仅本地、候选与返回上限收敛。
 * 仅做纯计算，不读取网络、不调用模型、不引入外部评分。
 */

import type { SpotlightPolicy, SpotlightPolicyOverrides } from './spotlightTypes';

/** 默认候选上限 */
export const DEFAULT_MAX_CANDIDATES = 5_000;

/** 默认返回条数上限 */
export const DEFAULT_MAX_TOP_N = 20;

/** 候选硬上限 */
export const HARD_MAX_CANDIDATES = 20_000;

/** 返回条数硬上限 */
export const HARD_MAX_TOP_N = 100;

/** 本地限定恒为 true（策略不可放开外发） */
const LOCAL_ONLY = true;

/**
 * 将可选数值收敛到 [min, max] 的整数区间。
 * @param value 原始值
 * @param fallback 缺省值
 * @param min 下界
 * @param max 上界
 * @returns 收敛后的整数
 */
function clampInt(value: number | undefined, fallback: number, min: number, max: number): number {
  // info 非有限值一律回落到缺省值，避免 NaN 破坏排序边界
  if (value === undefined || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, Math.floor(value)));
}

/**
 * 解析 Spotlight 生效策略。
 * @param overrides 策略覆盖项（缺省时返回默认关闭策略）
 * @returns 收敛后的生效策略
 */
export function resolveSpotlightPolicy(overrides?: SpotlightPolicyOverrides): SpotlightPolicy {
  return {
    // info 只有显式传入 true 才启用，缺省与其它取值均视为关闭
    enabled: overrides?.enabled === true,
    // info 本地限定不可被覆盖关闭
    localOnly: LOCAL_ONLY,
    maxCandidates: clampInt(overrides?.maxCandidates, DEFAULT_MAX_CANDIDATES, 1, HARD_MAX_CANDIDATES),
    maxTopN: clampInt(overrides?.maxTopN, DEFAULT_MAX_TOP_N, 1, HARD_MAX_TOP_N),
  };
}
