// info 七期能力设置契约：默认关闭且安全，主进程与渲染层共用同一形状

/** Eval 语言 */
export type Phase7EvalLanguage = 'js' | 'python';

/** WebKit 安装策略 */
export type Phase7WebkitInstallPolicy = 'manual' | 'on-demand';

/** WebKit 更新策略 */
export type Phase7WebkitUpdatePolicy = 'manual' | 'notify' | 'auto';

/** 预测引擎 */
export type Phase7PredictEngine = 'auto' | 'ngram' | 'smollm' | 'apple';

/** OVNFS 隔离后端 */
export type Phase7OvnfsBackend = 'worktree' | 'ovnfs';

/** 数值边界 */
export interface Phase7SettingBound {
  /** 最小值 */
  min: number;
  /** 最大值 */
  max: number;
}

/** Eval 设置 */
export interface Phase7EvalSettings {
  /** 是否启用 Eval */
  enabled: boolean;
  /** 会话语言 */
  language: Phase7EvalLanguage;
  /** 单单元格超时毫秒 */
  perCellTimeoutMs: number;
  /** 会话总预算毫秒 */
  totalBudgetMs: number;
  /** 最大单元格数量 */
  maxCells: number;
  /** 最大工具调用总数 */
  maxToolCalls: number;
  /** JS 内存上限字节 */
  memoryLimitBytes: number;
}

/** WebKit 安装与更新设置 */
export interface Phase7WebkitSettings {
  /** 安装策略 */
  installPolicy: Phase7WebkitInstallPolicy;
  /** 更新策略 */
  updatePolicy: Phase7WebkitUpdatePolicy;
  /** 是否允许降级 */
  allowDowngrade: boolean;
}

/** 专业工具设置 */
export interface Phase7ProToolsSettings {
  /** 是否启用专业工具 */
  enabled: boolean;
}

/** 下载设置 */
export interface Phase7DownloadsSettings {
  /** 单文件上限字节 */
  maxBytes: number;
  /** 并发数 */
  concurrency: number;
  /** 超时毫秒 */
  timeoutMs: number;
}

/** 预测设置 */
export interface Phase7PredictSettings {
  /** 是否启用预测 */
  enabled: boolean;
  /** 预测引擎 */
  engine: Phase7PredictEngine;
}

/** Tiny 模型设置 */
export interface Phase7TinySettings {
  /** 缓存大小上限字节 */
  cacheMaxBytes: number;
  /** 是否允许网络下载 */
  networkEnabled: boolean;
}

/** Spotlight 设置 */
export interface Phase7SpotlightSettings {
  /** 是否启用 Spotlight */
  enabled: boolean;
}

/** OVNFS 设置 */
export interface Phase7OvnfsSettings {
  /** 是否启用 OVNFS */
  enabled: boolean;
  /** 隔离后端 */
  backend: Phase7OvnfsBackend;
}

/** 七期能力设置 */
export interface Phase7CapabilitySettings {
  /** Eval */
  eval: Phase7EvalSettings;
  /** WebKit */
  webkit: Phase7WebkitSettings;
  /** 专业工具 */
  proTools: Phase7ProToolsSettings;
  /** 下载 */
  downloads: Phase7DownloadsSettings;
  /** 预测 */
  predict: Phase7PredictSettings;
  /** Tiny 模型 */
  tiny: Phase7TinySettings;
  /** Spotlight */
  spotlight: Phase7SpotlightSettings;
  /** OVNFS */
  ovnfs: Phase7OvnfsSettings;
}

/** Eval 数值边界表 */
export const PHASE7_EVAL_BOUNDS: Record<string, Phase7SettingBound> = {
  perCellTimeoutMs: { min: 100, max: 600_000 },
  totalBudgetMs: { min: 1_000, max: 3_600_000 },
  maxCells: { min: 1, max: 1_000 },
  maxToolCalls: { min: 0, max: 10_000 },
  memoryLimitBytes: { min: 1024 * 1024, max: 512 * 1024 * 1024 },
};

/** 下载数值边界表 */
export const PHASE7_DOWNLOADS_BOUNDS: Record<string, Phase7SettingBound> = {
  maxBytes: { min: 1, max: 8 * 1024 * 1024 * 1024 },
  concurrency: { min: 1, max: 16 },
  timeoutMs: { min: 1_000, max: 3_600_000 },
};

/** Tiny 缓存边界表 */
export const PHASE7_TINY_BOUNDS: Record<string, Phase7SettingBound> = {
  cacheMaxBytes: { min: 1, max: 8 * 1024 * 1024 * 1024 },
};

/** 默认七期能力设置（全部关闭或安全档） */
export const DEFAULT_PHASE7_CAPABILITY_SETTINGS: Phase7CapabilitySettings = {
  eval: {
    enabled: false,
    language: 'js',
    perCellTimeoutMs: 5_000,
    totalBudgetMs: 30_000,
    maxCells: 50,
    maxToolCalls: 50,
    memoryLimitBytes: 32 * 1024 * 1024,
  },
  webkit: {
    installPolicy: 'manual',
    updatePolicy: 'manual',
    allowDowngrade: false,
  },
  proTools: { enabled: false },
  downloads: {
    maxBytes: 1024 * 1024 * 1024,
    concurrency: 3,
    timeoutMs: 5 * 60 * 1000,
  },
  predict: { enabled: false, engine: 'auto' },
  tiny: { cacheMaxBytes: 1024 * 1024 * 1024, networkEnabled: false },
  spotlight: { enabled: false },
  ovnfs: { enabled: false, backend: 'worktree' },
};
