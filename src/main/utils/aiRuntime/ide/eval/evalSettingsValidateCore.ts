import { EVAL_OUTPUT_LIMIT_BOUNDS, EVAL_SETTINGS_BOUNDS } from './evalSettingsCore';
import type { EvalSettingBound } from './evalSettingsCore';
import { EvalSettingsValidationError } from './evalSettingsResolveTypes';
import type { EvalSettingsOverrides } from './evalSettingsResolveTypes';

// 允许覆盖的顶层键
const OVERRIDE_KEYS = new Set<string>([
  'enabled',
  'language',
  'perCellTimeoutMs',
  'idleTimeoutMs',
  'totalBudgetMs',
  'outputLimits',
  'memoryLimitBytes',
  'maxCells',
  'maxToolCalls',
  'maxCodeBytes',
  'maxPreludeBytes',
  'approvalTtlMs',
  'allowedRoots',
  'envPassthrough',
  'toolPolicy',
]);

// 允许覆盖的环境变量透传键
const ENV_PASSTHROUGH_KEYS = new Set<string>(['names', 'prefixes']);

// 允许覆盖的输出上限键
const OUTPUT_LIMIT_KEYS = new Set<string>(Object.keys(EVAL_OUTPUT_LIMIT_BOUNDS));

// 允许覆盖的工具策略键
const TOOL_POLICY_KEYS = new Set<string>([
  'enabled',
  'allowedTools',
  'requireApproval',
  'readOnly',
  'allowNetwork',
  'allowCommands',
  'maxCalls',
]);

// 工具策略布尔键
const TOOL_POLICY_BOOLEAN_KEYS = [
  'enabled',
  'requireApproval',
  'readOnly',
  'allowNetwork',
  'allowCommands',
] as const;

// 顶层数值键到范围映射
const NUMERIC_BOUNDS: Record<string, EvalSettingBound> = {
  perCellTimeoutMs: EVAL_SETTINGS_BOUNDS.perCellTimeoutMs,
  idleTimeoutMs: EVAL_SETTINGS_BOUNDS.idleTimeoutMs,
  totalBudgetMs: EVAL_SETTINGS_BOUNDS.totalBudgetMs,
  memoryLimitBytes: EVAL_SETTINGS_BOUNDS.memoryLimitBytes,
  maxCells: EVAL_SETTINGS_BOUNDS.maxCells,
  maxToolCalls: EVAL_SETTINGS_BOUNDS.maxToolCalls,
  maxCodeBytes: EVAL_SETTINGS_BOUNDS.maxCodeBytes,
  maxPreludeBytes: EVAL_SETTINGS_BOUNDS.maxPreludeBytes,
  approvalTtlMs: EVAL_SETTINGS_BOUNDS.approvalTtlMs,
};

// 判断普通对象
function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// 判断字符串数组
function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

// 校验对象中的未知键
function assertKnownKeys(
  value: Record<string, unknown>,
  allowed: Set<string>,
  prefix: string,
): void {
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) {
      throw new EvalSettingsValidationError(
        'unknown-setting',
        `${prefix}${key}`,
        `未知的 Eval 设置项：${prefix}${key}`,
      );
    }
  }
}

// 校验数值是否在范围内
function assertBound(value: unknown, key: string, bound: EvalSettingBound): void {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new EvalSettingsValidationError('invalid-limit', key, `Eval 设置 ${key} 必须是有效数字`);
  }
  if (value < bound.min || value > bound.max) {
    throw new EvalSettingsValidationError(
      'invalid-limit',
      key,
      `Eval 设置 ${key} 超出范围 ${bound.min}~${bound.max}`,
    );
  }
}

// 校验输出上限覆盖
function validateOutputLimits(value: unknown): void {
  if (!isPlainRecord(value)) {
    throw new EvalSettingsValidationError('invalid-setting', 'outputLimits', '输出上限必须是对象');
  }
  assertKnownKeys(value, OUTPUT_LIMIT_KEYS, 'outputLimits.');
  for (const [key, bound] of Object.entries(EVAL_OUTPUT_LIMIT_BOUNDS)) {
    if (value[key] !== undefined) {
      assertBound(value[key], `outputLimits.${key}`, bound);
    }
  }
}

// 校验环境变量透传白名单覆盖
function validateEnvPassthrough(value: unknown): void {
  if (!isPlainRecord(value)) {
    throw new EvalSettingsValidationError(
      'invalid-setting',
      'envPassthrough',
      '环境变量透传白名单必须是对象',
    );
  }
  assertKnownKeys(value, ENV_PASSTHROUGH_KEYS, 'envPassthrough.');
  for (const key of ['names', 'prefixes'] as const) {
    if (value[key] !== undefined && !isStringArray(value[key])) {
      throw new EvalSettingsValidationError(
        'invalid-setting',
        `envPassthrough.${key}`,
        '环境变量透传白名单必须是字符串数组',
      );
    }
  }
}

// 校验工具策略覆盖
function validateToolPolicy(value: unknown): void {
  if (!isPlainRecord(value)) {
    throw new EvalSettingsValidationError('invalid-setting', 'toolPolicy', '工具策略必须是对象');
  }
  assertKnownKeys(value, TOOL_POLICY_KEYS, 'toolPolicy.');
  if (value.maxCalls !== undefined) {
    assertBound(value.maxCalls, 'toolPolicy.maxCalls', EVAL_SETTINGS_BOUNDS.toolMaxCalls);
  }
  for (const key of TOOL_POLICY_BOOLEAN_KEYS) {
    if (value[key] !== undefined && typeof value[key] !== 'boolean') {
      throw new EvalSettingsValidationError(
        'invalid-setting',
        `toolPolicy.${key}`,
        `Eval 设置 toolPolicy.${key} 必须是布尔值`,
      );
    }
  }
  if (value.allowedTools !== undefined && !isStringArray(value.allowedTools)) {
    throw new EvalSettingsValidationError(
      'invalid-setting',
      'toolPolicy.allowedTools',
      '允许工具列表必须是字符串数组',
    );
  }
}

// 校验覆盖补丁
export function validateOverrides(patch: EvalSettingsOverrides): void {
  // 覆盖补丁的原始记录
  const record = patch as unknown as Record<string, unknown>;
  assertKnownKeys(record, OVERRIDE_KEYS, '');
  if (record.language !== undefined && record.language !== 'js' && record.language !== 'python') {
    throw new EvalSettingsValidationError(
      'unknown-language',
      'language',
      `不支持的 Eval 语言：${String(record.language)}`,
    );
  }
  if (record.enabled !== undefined && typeof record.enabled !== 'boolean') {
    throw new EvalSettingsValidationError('invalid-setting', 'enabled', 'Eval 启用开关必须是布尔值');
  }
  for (const [key, bound] of Object.entries(NUMERIC_BOUNDS)) {
    if (record[key] !== undefined) {
      assertBound(record[key], key, bound);
    }
  }
  if (record.outputLimits !== undefined) {
    validateOutputLimits(record.outputLimits);
  }
  if (record.envPassthrough !== undefined) {
    validateEnvPassthrough(record.envPassthrough);
  }
  if (record.toolPolicy !== undefined) {
    validateToolPolicy(record.toolPolicy);
  }
  if (record.allowedRoots !== undefined && !isStringArray(record.allowedRoots)) {
    throw new EvalSettingsValidationError(
      'invalid-setting',
      'allowedRoots',
      '允许根目录必须是字符串数组',
    );
  }
}
