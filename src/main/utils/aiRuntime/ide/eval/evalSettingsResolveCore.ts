import { isAbsolute, normalize, resolve as resolvePath } from 'node:path';

import { isPathWithinRoot } from '../../securityCore/pathContainmentCore';
import { normalizeEvalSettings } from './evalSettingsCore';
import type { EvalSettings, EvalSettingsLanguage } from './evalSettingsCore';
import { validateOverrides } from './evalSettingsValidateCore';
import { EvalSettingsValidationError } from './evalSettingsResolveTypes';
import type {
  EvalSettingsOverrides,
  EvalSettingsResolveInput,
} from './evalSettingsResolveTypes';

export { EvalSettingsValidationError } from './evalSettingsResolveTypes';
export type {
  EvalSettingsErrorCode,
  EvalSettingsOverrides,
  EvalSettingsResolveInput,
} from './evalSettingsResolveTypes';

// 过滤未定义字段，避免覆盖已有值
function definedValues<T extends object>(value: T | undefined): Partial<T> {
  // 过滤后的字段
  const result: Partial<T> = {};
  if (!value) {
    return result;
  }
  for (const [key, item] of Object.entries(value)) {
    if (item !== undefined) {
      Reflect.set(result, key, item);
    }
  }
  return result;
}

// 合并设置补丁，未定义字段保持原值
function mergeSettings(base: EvalSettings, patch: EvalSettingsOverrides): EvalSettings {
  return {
    enabled: patch.enabled ?? base.enabled,
    language: (patch.language as EvalSettingsLanguage | undefined) ?? base.language,
    perCellTimeoutMs: patch.perCellTimeoutMs ?? base.perCellTimeoutMs,
    idleTimeoutMs: patch.idleTimeoutMs ?? base.idleTimeoutMs,
    totalBudgetMs: patch.totalBudgetMs ?? base.totalBudgetMs,
    outputLimits: { ...base.outputLimits, ...definedValues(patch.outputLimits) },
    memoryLimitBytes: patch.memoryLimitBytes ?? base.memoryLimitBytes,
    maxCells: patch.maxCells ?? base.maxCells,
    maxToolCalls: patch.maxToolCalls ?? base.maxToolCalls,
    maxCodeBytes: patch.maxCodeBytes ?? base.maxCodeBytes,
    maxPreludeBytes: patch.maxPreludeBytes ?? base.maxPreludeBytes,
    approvalTtlMs: patch.approvalTtlMs ?? base.approvalTtlMs,
    allowedRoots: patch.allowedRoots ?? base.allowedRoots,
    envPassthrough: { ...base.envPassthrough, ...definedValues(patch.envPassthrough) },
    toolPolicy: { ...base.toolPolicy, ...definedValues(patch.toolPolicy) },
  };
}

// 解析并校验单个允许根目录
function resolveAllowedRoot(root: string, baseDir: string): string {
  // 去空白后的根目录
  const text = root.trim();
  if (text === '' || text.includes('\0')) {
    throw new EvalSettingsValidationError('unsafe-path', 'allowedRoots', `不安全的路径：${root}`);
  }
  if (text.split(/[\\/]/).includes('..')) {
    throw new EvalSettingsValidationError('unsafe-path', 'allowedRoots', `不安全的路径：${root}`);
  }
  // 解析后的绝对路径
  const absolute = isAbsolute(text) ? normalize(text) : resolvePath(baseDir, text);
  if (!isAbsolute(text)) {
    // 相对基准目录的包含判定；越界或符号链接逃逸时拒绝，`..name` 子项仍在根内
    if (!isPathWithinRoot(baseDir, absolute)) {
      throw new EvalSettingsValidationError('unsafe-path', 'allowedRoots', `不安全的路径：${root}`);
    }
  }
  return absolute;
}

// 解析允许根目录列表并去重
function resolveAllowedRoots(roots: string[], baseDir: string): string[] {
  // 解析后的根目录
  const resolved: string[] = [];
  for (const root of roots) {
    // 当前根目录的解析结果
    const item = resolveAllowedRoot(root, baseDir);
    if (!resolved.includes(item)) {
      resolved.push(item);
    }
  }
  return resolved;
}

// 校验并应用设置补丁
function applySettingsPatch(base: EvalSettings, patch?: EvalSettingsOverrides): EvalSettings {
  if (!patch) {
    return base;
  }
  validateOverrides(patch);
  return normalizeEvalSettings(mergeSettings(base, patch));
}

// 按 stored → injected → overrides 顺序解析 Eval 设置
export function resolveEvalSettings(input: EvalSettingsResolveInput = {}): EvalSettings {
  // 相对路径基准目录
  const baseDir = input.baseDir ?? process.cwd();
  // 持久化层归一化结果
  const stored = normalizeEvalSettings(input.stored);
  // 注入层合并结果
  const injected = applySettingsPatch(stored, input.injected);
  // 单次覆盖合并结果
  const resolved = applySettingsPatch(injected, input.overrides);
  return { ...resolved, allowedRoots: resolveAllowedRoots(resolved.allowedRoots, baseDir) };
}
