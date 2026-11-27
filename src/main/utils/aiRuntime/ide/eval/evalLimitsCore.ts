import type { EvalOutputLimits } from './evalTypes';

// 单个视图 JSON 的字节上限（32KiB）
export const EVAL_MAX_VIEW_BYTES = 32 * 1024;

// 单次输出保留的视图数量上限
export const EVAL_MAX_VIEWS = 16;

// 默认输出上限：50KiB 字节 / 3000 行 / 16 视图 / 单视图 32KiB
export const DEFAULT_EVAL_OUTPUT_LIMITS: EvalOutputLimits = {
  maxLines: 3000,
  maxBytes: 50 * 1024,
  maxDepth: 4,
  maxArrayItems: 50,
  maxObjectKeys: 50,
  maxViews: EVAL_MAX_VIEWS,
  maxViewBytes: EVAL_MAX_VIEW_BYTES,
};

// 合并调用方上限与默认上限
export function resolveEvalLimits(overrides?: Partial<EvalOutputLimits>): EvalOutputLimits {
  return { ...DEFAULT_EVAL_OUTPUT_LIMITS, ...overrides };
}
