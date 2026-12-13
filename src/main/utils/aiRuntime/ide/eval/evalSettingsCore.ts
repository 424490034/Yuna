import { DEFAULT_EVAL_OUTPUT_LIMITS } from './evalLimitsCore';
import {
  DEFAULT_EVAL_SETTINGS,
  EVAL_OUTPUT_LIMIT_BOUNDS,
  EVAL_SETTINGS_BOUNDS,
} from './evalSettingsTypes';
import type {
  EvalSettingBound,
  EvalSettings,
  EvalSettingsEnvPassthrough,
  EvalSettingsLanguage,
  EvalSettingsToolPolicy,
} from './evalSettingsTypes';
import type { EvalOutputLimits } from './evalTypes';
import type { EvalToolPolicyOptions } from './evalToolPolicyCore';

export {
  DEFAULT_EVAL_SETTINGS,
  EVAL_OUTPUT_LIMIT_BOUNDS,
  EVAL_SETTINGS_BOUNDS,
} from './evalSettingsTypes';
export type {
  EvalOutputLimitKey,
  EvalSettingBound,
  EvalSettings,
  EvalSettingsEnvPassthrough,
  EvalSettingsLanguage,
  EvalSettingsNumericKey,
  EvalSettingsToolPolicy,
} from './evalSettingsTypes';

// 判断普通对象
function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// 读取布尔值，仅接受 true/false
function readBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

// 读取钳制整数，非法回落默认值
function readClampedInt(value: unknown, fallback: number, bound: EvalSettingBound): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(bound.max, Math.max(bound.min, Math.trunc(value)));
}

// 归一化字符串列表，去空白并去重
function readStringList(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  // 归一化后的字符串
  const result: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') {
      continue;
    }
    // 去空白后的条目
    const text = item.trim();
    if (text !== '' && !result.includes(text)) {
      result.push(text);
    }
  }
  return result;
}

// 归一化输出上限
function normalizeOutputLimits(value: unknown): EvalOutputLimits {
  // 原始输出上限对象
  const source = isPlainRecord(value) ? value : {};
  // 默认输出上限
  const defaults = DEFAULT_EVAL_OUTPUT_LIMITS;
  return {
    maxLines: readClampedInt(source.maxLines, defaults.maxLines, EVAL_OUTPUT_LIMIT_BOUNDS.maxLines),
    maxBytes: readClampedInt(source.maxBytes, defaults.maxBytes, EVAL_OUTPUT_LIMIT_BOUNDS.maxBytes),
    maxDepth: readClampedInt(source.maxDepth, defaults.maxDepth, EVAL_OUTPUT_LIMIT_BOUNDS.maxDepth),
    maxArrayItems: readClampedInt(
      source.maxArrayItems,
      defaults.maxArrayItems,
      EVAL_OUTPUT_LIMIT_BOUNDS.maxArrayItems,
    ),
    maxObjectKeys: readClampedInt(
      source.maxObjectKeys,
      defaults.maxObjectKeys,
      EVAL_OUTPUT_LIMIT_BOUNDS.maxObjectKeys,
    ),
    maxViews: readClampedInt(source.maxViews, defaults.maxViews, EVAL_OUTPUT_LIMIT_BOUNDS.maxViews),
    maxViewBytes: readClampedInt(
      source.maxViewBytes,
      defaults.maxViewBytes,
      EVAL_OUTPUT_LIMIT_BOUNDS.maxViewBytes,
    ),
  };
}

// 归一化环境变量透传白名单，非法值回落空列表
function normalizeEnvPassthrough(value: unknown): EvalSettingsEnvPassthrough {
  // 原始白名单对象
  const source = isPlainRecord(value) ? value : {};
  return {
    names: readStringList(source.names),
    prefixes: readStringList(source.prefixes),
  };
}

// 归一化工具策略
function normalizeToolPolicy(value: unknown): EvalSettingsToolPolicy {
  // 原始工具策略对象
  const source = isPlainRecord(value) ? value : {};
  // 默认工具策略
  const defaults = DEFAULT_EVAL_SETTINGS.toolPolicy;
  return {
    enabled: readBoolean(source.enabled, defaults.enabled),
    allowedTools: readStringList(source.allowedTools),
    requireApproval: readBoolean(source.requireApproval, defaults.requireApproval),
    readOnly: readBoolean(source.readOnly, defaults.readOnly),
    allowNetwork: readBoolean(source.allowNetwork, defaults.allowNetwork),
    allowCommands: readBoolean(source.allowCommands, defaults.allowCommands),
    maxCalls: readClampedInt(source.maxCalls, defaults.maxCalls, EVAL_SETTINGS_BOUNDS.toolMaxCalls),
  };
}

// 归一化 Eval 语言，非法回落 JS
export function normalizeEvalSettingsLanguage(value: unknown): EvalSettingsLanguage {
  return value === 'python' ? 'python' : 'js';
}

// 归一化 Eval 设置：非法值回落、数值钳制
export function normalizeEvalSettings(raw?: unknown): EvalSettings {
  // 原始设置对象
  const source = isPlainRecord(raw) ? raw : {};
  return {
    enabled: readBoolean(source.enabled, DEFAULT_EVAL_SETTINGS.enabled),
    language: normalizeEvalSettingsLanguage(source.language),
    perCellTimeoutMs: readClampedInt(
      source.perCellTimeoutMs,
      DEFAULT_EVAL_SETTINGS.perCellTimeoutMs,
      EVAL_SETTINGS_BOUNDS.perCellTimeoutMs,
    ),
    idleTimeoutMs: readClampedInt(
      source.idleTimeoutMs,
      DEFAULT_EVAL_SETTINGS.idleTimeoutMs,
      EVAL_SETTINGS_BOUNDS.idleTimeoutMs,
    ),
    totalBudgetMs: readClampedInt(
      source.totalBudgetMs,
      DEFAULT_EVAL_SETTINGS.totalBudgetMs,
      EVAL_SETTINGS_BOUNDS.totalBudgetMs,
    ),
    outputLimits: normalizeOutputLimits(source.outputLimits),
    memoryLimitBytes: readClampedInt(
      source.memoryLimitBytes,
      DEFAULT_EVAL_SETTINGS.memoryLimitBytes,
      EVAL_SETTINGS_BOUNDS.memoryLimitBytes,
    ),
    maxCells: readClampedInt(
      source.maxCells,
      DEFAULT_EVAL_SETTINGS.maxCells,
      EVAL_SETTINGS_BOUNDS.maxCells,
    ),
    maxToolCalls: readClampedInt(
      source.maxToolCalls,
      DEFAULT_EVAL_SETTINGS.maxToolCalls,
      EVAL_SETTINGS_BOUNDS.maxToolCalls,
    ),
    maxCodeBytes: readClampedInt(
      source.maxCodeBytes,
      DEFAULT_EVAL_SETTINGS.maxCodeBytes,
      EVAL_SETTINGS_BOUNDS.maxCodeBytes,
    ),
    maxPreludeBytes: readClampedInt(
      source.maxPreludeBytes,
      DEFAULT_EVAL_SETTINGS.maxPreludeBytes,
      EVAL_SETTINGS_BOUNDS.maxPreludeBytes,
    ),
    approvalTtlMs: readClampedInt(
      source.approvalTtlMs,
      DEFAULT_EVAL_SETTINGS.approvalTtlMs,
      EVAL_SETTINGS_BOUNDS.approvalTtlMs,
    ),
    allowedRoots: readStringList(source.allowedRoots),
    envPassthrough: normalizeEnvPassthrough(source.envPassthrough),
    toolPolicy: normalizeToolPolicy(source.toolPolicy),
  };
}

// 将设置转换为工具策略选项
export function toEvalToolPolicyOptions(
  settings: EvalSettings,
  rootDir?: string,
): EvalToolPolicyOptions {
  return {
    enabled: settings.toolPolicy.enabled,
    allowedTools:
      settings.toolPolicy.allowedTools.length > 0 ? settings.toolPolicy.allowedTools : undefined,
    requireApproval: settings.toolPolicy.requireApproval,
    readOnly: settings.toolPolicy.readOnly,
    allowedPaths: settings.allowedRoots.length > 0 ? settings.allowedRoots : undefined,
    rootDir,
    allowNetwork: settings.toolPolicy.allowNetwork,
    allowCommands: settings.toolPolicy.allowCommands,
    maxCalls: settings.toolPolicy.maxCalls,
  };
}
