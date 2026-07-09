// info 推理 budget 计算工具
// info 同步自 cherry-studio src/shared/ai/reasoningBudget.ts
// info 根据 effort 等级和模型 token 限制计算 thinking_budget / budgetTokens
// info 被 reasoning.ts / modelParameters.ts 消费

import { findTokenLimit } from './modelPredicates';
import { EFFORT_RATIO, type ReasoningEffortOption } from './reasoningConstants';

// info 未知模型的兜底 token 限制
// info 当 findTokenLimit 无命中时，使用此兜底值（renderer Code 页面场景）
// info computeBudgetTokens 中的 Math.max(1024, ...) 强制下限
export const FALLBACK_TOKEN_LIMIT = { min: 1024, max: 16384 };

// info 计算 budget token 数
// info 公式：budget = floor((max - min) * ratio + min)，再 cap 到 maxTokens，下限 1024
export function computeBudgetTokens(
  tokenLimit: { min: number; max: number },
  effortRatio: number,
  maxTokens?: number,
): number {
  // info 按 ratio 在 [min, max] 区间线性插值
  const budget = Math.floor((tokenLimit.max - tokenLimit.min) * effortRatio + tokenLimit.min);
  // info cap 到 maxTokens（如果提供）
  const capped = maxTokens !== undefined ? Math.min(budget, maxTokens) : budget;
  // info 强制下限 1024
  return Math.max(1024, capped);
}

// info thinking budget 计算选项
export interface ThinkingBudgetOptions {
  // info 当 findTokenLimit 无命中时，是否使用 FALLBACK_TOKEN_LIMIT 兜底
  // info true: 返回基于兜底值的 budget（renderer Code 页面）
  // info false: 返回 undefined（主路径，让缺失条目上游体现为"无 budget"）
  fallbackOnUnknown?: boolean;
}

// info 解析 thinking_budget / budgetTokens 值
// info 根据用户的 effort 设置和模型 token 限制计算
// info 同步自 cherry-studio getThinkingBudget
export function getThinkingBudget(
  maxTokens: number | undefined,
  reasoningEffort: string | undefined,
  modelId: string,
  effortRatioMap: Record<string, number> = EFFORT_RATIO,
  opts: ThinkingBudgetOptions = {},
): number | undefined {
  // info 'undefined' / 'none' 表示关闭思考，返回 undefined
  if (reasoningEffort === undefined || reasoningEffort === 'none') {
    return undefined;
  }

  const tokenLimit = findTokenLimit(modelId);
  if (!tokenLimit) {
    // info 无命中且不兜底 → 返回 undefined
    if (!opts.fallbackOnUnknown) return undefined;
    // info 兜底路径：使用 FALLBACK_TOKEN_LIMIT
    const ratio = effortRatioMap[reasoningEffort] ?? effortRatioMap.high;
    return computeBudgetTokens(FALLBACK_TOKEN_LIMIT, ratio, maxTokens);
  }

  // info 命中：使用 effortRatioMap 查找 ratio，未知 effort 回退到 high
  // info 防止未知 effort key 产生 NaN 被 Anthropic/Claude SDK 拒绝
  const ratio = effortRatioMap[reasoningEffort] ?? effortRatioMap.high;
  return computeBudgetTokens(tokenLimit, ratio, maxTokens);
}

// info 获取兜底 budget token（当模型不在注册表时）
// info 同步自 cherry-studio getFallbackBudgetTokens
export function getFallbackBudgetTokens(
  reasoningEffort: string | undefined,
  maxTokens?: number,
): number | undefined {
  if (reasoningEffort === undefined || reasoningEffort === 'none') {
    return undefined;
  }
  const ratio = EFFORT_RATIO[reasoningEffort as ReasoningEffortOption] ?? EFFORT_RATIO.high;
  return computeBudgetTokens(FALLBACK_TOKEN_LIMIT, ratio, maxTokens);
}
