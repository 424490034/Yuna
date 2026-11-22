import type { EvalOutputLimits } from './evalTypes';

// 默认输出上限：兼顾可读性与上下文占用
export const DEFAULT_EVAL_OUTPUT_LIMITS: EvalOutputLimits = {
  maxLines: 200,
  maxBytes: 32 * 1024,
  maxDepth: 4,
  maxArrayItems: 50,
  maxObjectKeys: 50,
};

// 合并调用方上限与默认上限
export function resolveEvalLimits(overrides?: Partial<EvalOutputLimits>): EvalOutputLimits {
  return { ...DEFAULT_EVAL_OUTPUT_LIMITS, ...overrides };
}
