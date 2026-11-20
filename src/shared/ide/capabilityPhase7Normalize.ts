// info 七期能力设置归一化：非法分区、未知字段与损坏值均回落安全默认

import {
  DEFAULT_PHASE7_CAPABILITY_SETTINGS,
  PHASE7_DOWNLOADS_BOUNDS,
  PHASE7_EVAL_BOUNDS,
  PHASE7_TINY_BOUNDS,
  type Phase7CapabilitySettings,
  type Phase7DownloadsSettings,
  type Phase7EvalLanguage,
  type Phase7EvalSettings,
  type Phase7OvnfsBackend,
  type Phase7OvnfsSettings,
  type Phase7PredictEngine,
  type Phase7PredictSettings,
  type Phase7TinySettings,
  type Phase7WebkitInstallPolicy,
  type Phase7WebkitSettings,
  type Phase7WebkitUpdatePolicy,
} from './capabilityPhase7Settings';

/** 判断普通对象 */
function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 读取布尔值，非布尔回落默认 */
function readBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

/** 钳制整数，非法或非有限值回落默认 */
export function clampPhase7Int(
  value: unknown,
  fallback: number,
  min: number,
  max: number,
): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

/** 归一 Eval 语言 */
function normalizeEvalLanguage(value: unknown): Phase7EvalLanguage {
  return value === 'python' ? 'python' : 'js';
}

/** 归一 WebKit 安装策略 */
function normalizeWebkitInstallPolicy(value: unknown): Phase7WebkitInstallPolicy {
  return value === 'on-demand' ? 'on-demand' : 'manual';
}

/** 归一 WebKit 更新策略 */
function normalizeWebkitUpdatePolicy(value: unknown): Phase7WebkitUpdatePolicy {
  return value === 'auto' ? 'auto' : value === 'notify' ? 'notify' : 'manual';
}

/** 归一预测引擎 */
function normalizePredictEngine(value: unknown): Phase7PredictEngine {
  if (value === 'ngram' || value === 'smollm' || value === 'apple') {
    return value;
  }
  return 'auto';
}

/** 归一 OVNFS 后端 */
function normalizeOvnfsBackend(value: unknown): Phase7OvnfsBackend {
  return value === 'ovnfs' ? 'ovnfs' : 'worktree';
}

/** 归一 Eval 分区 */
function normalizeEvalSection(value: unknown): Phase7EvalSettings {
  // 原始分区对象（坏形状回落空对象）
  const source = isPlainRecord(value) ? value : {};
  // 该分区默认值
  const defaults = DEFAULT_PHASE7_CAPABILITY_SETTINGS.eval;
  return {
    enabled: readBoolean(source.enabled, defaults.enabled),
    language: normalizeEvalLanguage(source.language),
    perCellTimeoutMs: clampPhase7Int(
      source.perCellTimeoutMs,
      defaults.perCellTimeoutMs,
      PHASE7_EVAL_BOUNDS.perCellTimeoutMs.min,
      PHASE7_EVAL_BOUNDS.perCellTimeoutMs.max,
    ),
    totalBudgetMs: clampPhase7Int(
      source.totalBudgetMs,
      defaults.totalBudgetMs,
      PHASE7_EVAL_BOUNDS.totalBudgetMs.min,
      PHASE7_EVAL_BOUNDS.totalBudgetMs.max,
    ),
    maxCells: clampPhase7Int(
      source.maxCells,
      defaults.maxCells,
      PHASE7_EVAL_BOUNDS.maxCells.min,
      PHASE7_EVAL_BOUNDS.maxCells.max,
    ),
    maxToolCalls: clampPhase7Int(
      source.maxToolCalls,
      defaults.maxToolCalls,
      PHASE7_EVAL_BOUNDS.maxToolCalls.min,
      PHASE7_EVAL_BOUNDS.maxToolCalls.max,
    ),
    memoryLimitBytes: clampPhase7Int(
      source.memoryLimitBytes,
      defaults.memoryLimitBytes,
      PHASE7_EVAL_BOUNDS.memoryLimitBytes.min,
      PHASE7_EVAL_BOUNDS.memoryLimitBytes.max,
    ),
  };
}

/** 归一 WebKit 分区 */
function normalizeWebkitSection(value: unknown): Phase7WebkitSettings {
  // 原始分区对象（坏形状回落空对象）
  const source = isPlainRecord(value) ? value : {};
  // 该分区默认值
  const defaults = DEFAULT_PHASE7_CAPABILITY_SETTINGS.webkit;
  return {
    installPolicy: normalizeWebkitInstallPolicy(source.installPolicy),
    updatePolicy: normalizeWebkitUpdatePolicy(source.updatePolicy),
    allowDowngrade: readBoolean(source.allowDowngrade, defaults.allowDowngrade),
  };
}

/** 归一下载分区 */
function normalizeDownloadsSection(value: unknown): Phase7DownloadsSettings {
  // 原始分区对象（坏形状回落空对象）
  const source = isPlainRecord(value) ? value : {};
  // 该分区默认值
  const defaults = DEFAULT_PHASE7_CAPABILITY_SETTINGS.downloads;
  return {
    maxBytes: clampPhase7Int(
      source.maxBytes,
      defaults.maxBytes,
      PHASE7_DOWNLOADS_BOUNDS.maxBytes.min,
      PHASE7_DOWNLOADS_BOUNDS.maxBytes.max,
    ),
    concurrency: clampPhase7Int(
      source.concurrency,
      defaults.concurrency,
      PHASE7_DOWNLOADS_BOUNDS.concurrency.min,
      PHASE7_DOWNLOADS_BOUNDS.concurrency.max,
    ),
    timeoutMs: clampPhase7Int(
      source.timeoutMs,
      defaults.timeoutMs,
      PHASE7_DOWNLOADS_BOUNDS.timeoutMs.min,
      PHASE7_DOWNLOADS_BOUNDS.timeoutMs.max,
    ),
  };
}

/** 归一预测分区 */
function normalizePredictSection(value: unknown): Phase7PredictSettings {
  // 原始分区对象（坏形状回落空对象）
  const source = isPlainRecord(value) ? value : {};
  // 该分区默认值
  const defaults = DEFAULT_PHASE7_CAPABILITY_SETTINGS.predict;
  return {
    enabled: readBoolean(source.enabled, defaults.enabled),
    engine: normalizePredictEngine(source.engine),
  };
}

/** 归一 Tiny 分区 */
function normalizeTinySection(value: unknown): Phase7TinySettings {
  // 原始分区对象（坏形状回落空对象）
  const source = isPlainRecord(value) ? value : {};
  // 该分区默认值
  const defaults = DEFAULT_PHASE7_CAPABILITY_SETTINGS.tiny;
  return {
    cacheMaxBytes: clampPhase7Int(
      source.cacheMaxBytes,
      defaults.cacheMaxBytes,
      PHASE7_TINY_BOUNDS.cacheMaxBytes.min,
      PHASE7_TINY_BOUNDS.cacheMaxBytes.max,
    ),
    networkEnabled: readBoolean(source.networkEnabled, defaults.networkEnabled),
  };
}

/** 归一 OVNFS 分区 */
function normalizeOvnfsSection(value: unknown): Phase7OvnfsSettings {
  // 原始分区对象（坏形状回落空对象）
  const source = isPlainRecord(value) ? value : {};
  // 该分区默认值
  const defaults = DEFAULT_PHASE7_CAPABILITY_SETTINGS.ovnfs;
  return {
    enabled: readBoolean(source.enabled, defaults.enabled),
    backend: normalizeOvnfsBackend(source.backend),
  };
}

/** 归一七期能力设置：非法分区、未知字段与损坏值均回落安全默认 */
export function normalizePhase7CapabilitySettings(raw?: unknown): Phase7CapabilitySettings {
  // 原始七期设置对象（坏形状回落空对象）
  const source = isPlainRecord(raw) ? raw : {};
  // 专业工具分区
  const proTools = isPlainRecord(source.proTools) ? source.proTools : {};
  // Spotlight 分区
  const spotlight = isPlainRecord(source.spotlight) ? source.spotlight : {};
  return {
    eval: normalizeEvalSection(source.eval),
    webkit: normalizeWebkitSection(source.webkit),
    proTools: {
      enabled: readBoolean(
        proTools.enabled,
        DEFAULT_PHASE7_CAPABILITY_SETTINGS.proTools.enabled,
      ),
    },
    downloads: normalizeDownloadsSection(source.downloads),
    predict: normalizePredictSection(source.predict),
    tiny: normalizeTinySection(source.tiny),
    spotlight: {
      enabled: readBoolean(
        spotlight.enabled,
        DEFAULT_PHASE7_CAPABILITY_SETTINGS.spotlight.enabled,
      ),
    },
    ovnfs: normalizeOvnfsSection(source.ovnfs),
  };
}
