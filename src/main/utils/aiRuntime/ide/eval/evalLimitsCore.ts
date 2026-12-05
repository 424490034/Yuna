import type { EvalOutputLimits } from './evalTypes';

// 单个视图 JSON 的字节上限（32KiB）
export const EVAL_MAX_VIEW_BYTES = 32 * 1024;

// 默认空闲阈值（5 分钟），高于默认单单元格与总预算，避免影响常规执行
export const DEFAULT_EVAL_IDLE_TIMEOUT_MS = 5 * 60_000;

// 空闲阈值边界：0 表示关闭，最长为 1 小时，保证看门狗有界
export const EVAL_IDLE_TIMEOUT_BOUNDS = { min: 0, max: 60 * 60_000 };

// 空闲阈值环境变量名
export const EVAL_IDLE_TIMEOUT_ENV = 'YUNA_EVAL_IDLE_TIMEOUT_MS';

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

// 归一化空闲阈值：非法回落默认，不大于零表示关闭，正数钳制到边界
export function resolveEvalIdleTimeoutMs(override?: number): number {
  if (typeof override !== 'number' || !Number.isFinite(override)) {
    return DEFAULT_EVAL_IDLE_TIMEOUT_MS;
  }
  if (override <= 0) {
    return 0;
  }
  return Math.min(
    EVAL_IDLE_TIMEOUT_BOUNDS.max,
    Math.max(EVAL_IDLE_TIMEOUT_BOUNDS.min, Math.trunc(override)),
  );
}

// 从环境变量读取空闲阈值覆盖，非法或缺失时返回 undefined
export function readEvalIdleTimeoutEnv(env: NodeJS.ProcessEnv = process.env): number | undefined {
  const raw = env[EVAL_IDLE_TIMEOUT_ENV];
  if (typeof raw !== 'string' || raw.trim() === '') {
    return undefined;
  }
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? Math.trunc(parsed) : undefined;
}
