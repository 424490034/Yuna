// info eval 自动转后台的会话设置注入：worker 会话 Settings.isolated 默认开启并设定阈值
// info 上游键为 eval.autoBackground.enabled 与 eval.autoBackground.thresholdMs

/** 自动转后台默认开启 */
export const EVAL_AUTO_BACKGROUND_ENABLED_DEFAULT = true;

/** 自动转后台默认阈值（毫秒）：约 30 秒后转入后台 */
export const EVAL_AUTO_BACKGROUND_THRESHOLD_MS_DEFAULT = 30_000;

/** yuna 侧可覆盖的 eval 自动转后台设置（预留设置项接线点） */
export interface EvalAutoBackgroundOverrides {
  /** 是否开启自动转后台 */
  enabled?: boolean;
  /** 阈值（毫秒；仅接受有限正数） */
  thresholdMs?: number;
}

/** 判定阈值是否可用（有限正数） */
function isValidThreshold(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

/** 解析生效阈值：合法覆盖值优先，否则回落默认值 */
export function resolveEvalAutoBackgroundThresholdMs(
  overrides?: EvalAutoBackgroundOverrides,
): number {
  return isValidThreshold(overrides?.thresholdMs)
    ? Math.floor(overrides.thresholdMs)
    : EVAL_AUTO_BACKGROUND_THRESHOLD_MS_DEFAULT;
}

/** 解析生效开关：显式布尔值优先，否则回落默认开启 */
export function resolveEvalAutoBackgroundEnabled(
  overrides?: EvalAutoBackgroundOverrides,
): boolean {
  return typeof overrides?.enabled === 'boolean'
    ? overrides.enabled
    : EVAL_AUTO_BACKGROUND_ENABLED_DEFAULT;
}

/**
 * 生成 Settings.isolated 使用的点分键覆盖。
 * 只写 eval 自动转后台两个键，不触碰 task.perCallModel 等其他开关。
 */
export function resolveEvalAutoBackgroundSettings(
  overrides?: EvalAutoBackgroundOverrides,
): Record<string, unknown> {
  return {
    'eval.autoBackground.enabled': resolveEvalAutoBackgroundEnabled(overrides),
    'eval.autoBackground.thresholdMs': resolveEvalAutoBackgroundThresholdMs(overrides),
  };
}

/** 合并会话设置覆盖：lsp.* 与 eval 自动转后台键，其余开关保持上游默认 */
export function mergeSessionSettingsOverrides(
  lspOverrides: Record<string, unknown>,
  evalOverrides?: EvalAutoBackgroundOverrides,
): Record<string, unknown> {
  return {
    ...lspOverrides,
    ...resolveEvalAutoBackgroundSettings(evalOverrides),
  };
}
