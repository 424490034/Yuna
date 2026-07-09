// info 推理努力等级常量与类型
// info 同步自 cherry-studio src/shared/utils/reasoning.ts
// info 定义 EFFORT_RATIO 表与 ReasoningEffortOption 类型
// info 被 reasoning.ts / modelParameters.ts / reasoningBudget.ts 共同消费

// info 推理努力等级选项
// info 基于 OpenAI reasoning effort 扩展，适配多 provider
export type ReasoningEffortOption =
  | 'default'
  | 'none'
  | 'minimal'
  | 'low'
  | 'medium'
  | 'high'
  | 'xhigh'
  | 'auto';

// info 努力等级 → token 占比映射表
// info 用于计算 thinking budget：budget = (max - min) * ratio + min
export const EFFORT_RATIO: Record<ReasoningEffortOption, number> = {
  // info 'default' 不应被直接使用，占位 0
  default: 0,
  // info 'none' 接近 0 但保留极小值避免完全无思考
  none: 0.01,
  // info 'minimal' 仅 GPT-5 等少数模型支持
  minimal: 0.05,
  low: 0.05,
  medium: 0.5,
  high: 0.8,
  xhigh: 0.9,
  // info 'auto' 使用最大比例（某些 provider 等同 'default'）
  auto: 2,
};

// info 判断是否为"关闭思考"语义的 effort 值
export function isDisabledReasoningEffort(effort: string | undefined): boolean {
  return effort === undefined || effort === 'none' || effort === 'default';
}
