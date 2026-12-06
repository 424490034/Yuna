/**
 * 流中规则设置解析
 *
 * 默认关闭；设置快照读取 agent.streamRules，环境变量
 * YUAN_TTSR_STREAM_RULES 可整体覆盖。非法配置降级为关闭并给出告警。
 */
import { getBuiltinStreamRules } from './builtinStreamRules';
import {
  TTSR_STREAM_DEFAULT_HOLDBACK_CHARS,
  TTSR_STREAM_DEFAULT_MAX_BUFFER_CHARS,
  TTSR_STREAM_MAX_HOLDBACK_CHARS,
  TTSR_STREAM_MIN_BUFFER_CHARS,
  type TtsrRepeatPolicy,
  type TtsrStreamAction,
  type TtsrStreamRule,
  type TtsrStreamRuleConfig,
  type TtsrStreamSource,
} from './ttsrRuleTypes';

export { TTSR_STREAM_DEFAULT_HOLDBACK_CHARS };

/** 环境变量名 */
export const TTSR_STREAM_RULES_ENV = 'YUAN_TTSR_STREAM_RULES';

/** 设置解析结果 */
export interface TtsrStreamSettingsResolution {
  /** 规则配置 */
  config: TtsrStreamRuleConfig;
  /** 配置告警 */
  warning?: string;
}

/** 判断是否为普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 判断是否合法来源 */
function isSource(value: unknown): value is TtsrStreamSource {
  return value === 'text' || value === 'thinking' || value === 'tool';
}

/** 判断是否合法动作 */
function isAction(value: unknown): value is TtsrStreamAction {
  return value === 'warn' || value === 'interrupt' || value === 'replace';
}

/** 判断是否合法重复策略 */
function isRepeat(value: unknown): value is TtsrRepeatPolicy {
  return value === 'once' || value === 'always' || typeof value === 'number';
}

/** 归一化输出滞留 */
function normalizeHoldback(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return TTSR_STREAM_DEFAULT_HOLDBACK_CHARS;
  }
  return Math.min(TTSR_STREAM_MAX_HOLDBACK_CHARS, Math.floor(value));
}

/** 归一化缓冲上限 */
function normalizeMaxBuffer(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return TTSR_STREAM_DEFAULT_MAX_BUFFER_CHARS;
  }
  return Math.max(TTSR_STREAM_MIN_BUFFER_CHARS, Math.floor(value));
}

/** 解析模式字段（正则或结构模式共用） */
function parsePattern(value: unknown): string | string[] | undefined {
  if (typeof value === 'string' && value.trim()) {
    return value;
  }
  if (Array.isArray(value)) {
    const patterns = value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
    return patterns.length > 0 ? patterns : undefined;
  }
  return undefined;
}

/** 解析作用域字段 */
function parseScope(value: unknown): TtsrStreamRule['scope'] | undefined {
  if (isSource(value)) {
    return value;
  }
  if (!Array.isArray(value)) {
    return undefined;
  }
  const scopes = value.filter(isSource);
  return scopes.length > 0 ? scopes : undefined;
}

/** 解析单条规则 */
function parseRule(value: unknown): TtsrStreamRule | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const name = typeof value.name === 'string' ? value.name.trim() : '';
  const pattern = parsePattern(value.pattern);
  const astCondition = parsePattern(value.astCondition);
  const question = typeof value.question === 'string' ? value.question.trim() : '';
  if (!name || (pattern === undefined && astCondition === undefined && !question)) {
    return undefined;
  }
  const rule: TtsrStreamRule = { name };
  if (pattern !== undefined) {
    rule.pattern = pattern;
  }
  if (astCondition !== undefined) {
    rule.astCondition = astCondition;
  }
  if (question) {
    rule.question = question;
  }
  if (typeof value.flags === 'string') {
    rule.flags = value.flags;
  }
  if (isAction(value.action)) {
    rule.action = value.action;
  }
  const scope = parseScope(value.scope);
  if (scope !== undefined) {
    rule.scope = scope;
  }
  if (typeof value.correction === 'string') {
    rule.correction = value.correction;
  }
  if (typeof value.replacement === 'string') {
    rule.replacement = value.replacement;
  }
  if (isRepeat(value.repeat)) {
    rule.repeat = value.repeat;
  }
  if (typeof value.enabled === 'boolean') {
    rule.enabled = value.enabled;
  }
  return rule;
}

/** 解析规则清单 */
function parseRules(value: unknown): { rules: TtsrStreamRule[]; invalid: number } {
  if (!Array.isArray(value)) {
    return { rules: [], invalid: value === undefined ? 0 : 1 };
  }
  const rules: TtsrStreamRule[] = [];
  let invalid = 0;
  for (const item of value) {
    const rule = parseRule(item);
    if (rule) {
      rules.push(rule);
    } else {
      invalid += 1;
    }
  }
  return { rules, invalid };
}

/** 解析字符串白名单 */
function parseAllowRules(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  return value.filter((item): item is string => typeof item === 'string').map((item) => item.trim());
}

/** 解析禁用规则名清单（去空白、去空串） */
function parseDisabledRules(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const names = value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
  return names.length > 0 ? names : undefined;
}

/**
 * 合并内置默认规则：用户规则同名优先，禁用名单整体剔除。
 * @param userRules 用户配置规则
 * @param disabledRules 禁用名单
 * @param builtinRules 内置规则开关（仅显式 false 关闭）
 * @returns 合并后的规则清单
 */
function mergeBuiltinRules(
  userRules: readonly TtsrStreamRule[],
  disabledRules: readonly string[] | undefined,
  builtinRules: boolean | undefined,
): TtsrStreamRule[] {
  if (builtinRules === false) {
    return [...userRules];
  }
  const disabled = new Set(disabledRules ?? []);
  const seen = new Set(userRules.map((rule) => rule.name));
  const merged = userRules.filter((rule) => !disabled.has(rule.name));
  for (const rule of getBuiltinStreamRules(disabled)) {
    if (seen.has(rule.name)) {
      continue;
    }
    merged.push(rule);
  }
  return merged;
}

/** 解析规则配置对象 */
function parseConfig(value: Record<string, unknown>): { config: TtsrStreamRuleConfig; warnings: string[] } {
  const warnings: string[] = [];
  const parsedRules = parseRules(value.rules);
  if (parsedRules.invalid > 0) {
    warnings.push(`部分规则条目无效，已跳过 ${parsedRules.invalid} 条`);
  }
  const allowRules = parseAllowRules(value.allowRules);
  if (value.allowRules !== undefined && allowRules === undefined) {
    warnings.push('allowRules 必须是字符串数组，已忽略白名单');
  }
  const disabledRules = parseDisabledRules(value.disabledRules);
  const builtinRules =
    value.builtinRules === false ? false : value.builtinRules === true ? true : undefined;
  const enabled = value.enabled !== false;
  // info 内置默认规则随开关合并；用户同名规则优先，禁用名单整体剔除
  const rules = enabled
    ? mergeBuiltinRules(parsedRules.rules, disabledRules, builtinRules)
    : parsedRules.rules;
  return {
    config: {
      enabled,
      rules,
      ...(allowRules !== undefined ? { allowRules } : {}),
      ...(builtinRules !== undefined ? { builtinRules } : {}),
      ...(disabledRules !== undefined ? { disabledRules } : {}),
      holdbackChars: normalizeHoldback(value.holdbackChars),
      maxBufferChars: normalizeMaxBuffer(value.maxBufferChars),
    },
    warnings,
  };
}

/** 解析环境变量覆盖 */
function parseEnvOverride(env: NodeJS.ProcessEnv): {
  config?: TtsrStreamRuleConfig;
  warning?: string;
} {
  const raw = env[TTSR_STREAM_RULES_ENV];
  if (raw === undefined || raw.trim().length === 0) {
    return {};
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) {
      return { warning: `${TTSR_STREAM_RULES_ENV} 必须是 JSON 对象` };
    }
    const result = parseConfig(parsed);
    return {
      config: result.config,
      ...(result.warnings.length > 0 ? { warning: result.warnings.join('；') } : {}),
    };
  } catch (error) {
    return {
      warning: `${TTSR_STREAM_RULES_ENV} 解析失败：${
        error instanceof Error ? error.message : String(error)
      }`,
    };
  }
}

/**
 * 解析流规则配置
 *
 * @param input 设置快照与环境变量
 * @returns 配置与告警（默认关闭）
 */
export function resolveTtsrStreamRuleConfig(
  input: { snapshot?: Record<string, unknown>; env?: NodeJS.ProcessEnv } = {},
): TtsrStreamSettingsResolution {
  const env = input.env ?? process.env;
  const envResult = parseEnvOverride(env);
  if (envResult.config) {
    return { config: envResult.config, ...(envResult.warning ? { warning: envResult.warning } : {}) };
  }
  if (envResult.warning) {
    return {
      config: { enabled: false, rules: [] },
      warning: envResult.warning,
    };
  }
  const raw = input.snapshot?.streamRules;
  if (raw === undefined) {
    // info 缺省按开启处理并合并内置规则（与设置默认值一致）
    const defaults = parseConfig({});
    return { config: defaults.config };
  }
  if (!isRecord(raw)) {
    return {
      config: { enabled: false, rules: [] },
      warning: 'streamRules 配置必须是对象',
    };
  }
  const result = parseConfig(raw);
  return {
    config: result.config,
    ...(result.warnings.length > 0 ? { warning: result.warnings.join('；') } : {}),
  };
}
