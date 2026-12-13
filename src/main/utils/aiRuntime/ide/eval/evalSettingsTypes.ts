import {
  DEFAULT_EVAL_IDLE_TIMEOUT_MS,
  DEFAULT_EVAL_OUTPUT_LIMITS,
  EVAL_IDLE_TIMEOUT_BOUNDS,
} from './evalLimitsCore';
import type { EvalOutputLimits } from './evalTypes';

// Eval 设置语言
export type EvalSettingsLanguage = 'js' | 'python';

// 数值设置范围
export interface EvalSettingBound {
  // 最小值
  min: number;
  // 最大值
  max: number;
}

// 数值设置键
export type EvalSettingsNumericKey =
  | 'perCellTimeoutMs'
  | 'idleTimeoutMs'
  | 'totalBudgetMs'
  | 'memoryLimitBytes'
  | 'maxCells'
  | 'maxToolCalls'
  | 'maxCodeBytes'
  | 'maxPreludeBytes'
  | 'approvalTtlMs'
  | 'toolMaxCalls';

// 输出上限数值键
export type EvalOutputLimitKey = keyof EvalOutputLimits;

// 数值设置范围表
export const EVAL_SETTINGS_BOUNDS: Record<EvalSettingsNumericKey, EvalSettingBound> = {
  perCellTimeoutMs: { min: 100, max: 600_000 },
  idleTimeoutMs: EVAL_IDLE_TIMEOUT_BOUNDS,
  totalBudgetMs: { min: 1_000, max: 3_600_000 },
  memoryLimitBytes: { min: 1024 * 1024, max: 512 * 1024 * 1024 },
  maxCells: { min: 1, max: 1000 },
  maxToolCalls: { min: 0, max: 10_000 },
  maxCodeBytes: { min: 16, max: 1024 * 1024 },
  maxPreludeBytes: { min: 0, max: 256 * 1024 },
  approvalTtlMs: { min: 1_000, max: 600_000 },
  toolMaxCalls: { min: 0, max: 10_000 },
};

// 输出上限范围表
export const EVAL_OUTPUT_LIMIT_BOUNDS: Record<EvalOutputLimitKey, EvalSettingBound> = {
  maxLines: { min: 1, max: 10_000 },
  maxBytes: { min: 64, max: 10 * 1024 * 1024 },
  maxDepth: { min: 1, max: 20 },
  maxArrayItems: { min: 1, max: 10_000 },
  maxObjectKeys: { min: 1, max: 10_000 },
  maxViews: { min: 0, max: 16 },
  maxViewBytes: { min: 64, max: 32 * 1024 },
};

// Eval 环境变量透传白名单
export interface EvalSettingsEnvPassthrough {
  // 精确变量名
  names: string[];
  // 变量名前缀
  prefixes: string[];
}

// Eval 工具策略设置
export interface EvalSettingsToolPolicy {
  // 是否启用工具
  enabled: boolean;
  // 允许的工具名称
  allowedTools: string[];
  // 是否要求审批
  requireApproval: boolean;
  // 只读模式
  readOnly: boolean;
  // 是否允许网络访问
  allowNetwork: boolean;
  // 是否允许命令执行
  allowCommands: boolean;
  // 最大工具调用次数
  maxCalls: number;
}

// Eval 设置
export interface EvalSettings {
  // 是否启用 Eval
  enabled: boolean;
  // 会话语言
  language: EvalSettingsLanguage;
  // 单单元格超时
  perCellTimeoutMs: number;
  // 空闲超时阈值，0 表示关闭
  idleTimeoutMs: number;
  // 会话总预算
  totalBudgetMs: number;
  // 输出上限
  outputLimits: EvalOutputLimits;
  // JS 内存上限
  memoryLimitBytes: number;
  // 最大单元格数量
  maxCells: number;
  // 最大工具调用总数
  maxToolCalls: number;
  // 最大代码字节数
  maxCodeBytes: number;
  // 最大前置代码字节数
  maxPreludeBytes: number;
  // 审批有效期
  approvalTtlMs: number;
  // 允许访问的根目录
  allowedRoots: string[];
  // Python 环境变量透传白名单
  envPassthrough: EvalSettingsEnvPassthrough;
  // 工具策略
  toolPolicy: EvalSettingsToolPolicy;
}

// 默认 Eval 设置：默认关闭，工具默认关闭
export const DEFAULT_EVAL_SETTINGS: EvalSettings = {
  enabled: false,
  language: 'js',
  perCellTimeoutMs: 5000,
  idleTimeoutMs: DEFAULT_EVAL_IDLE_TIMEOUT_MS,
  totalBudgetMs: 30_000,
  outputLimits: { ...DEFAULT_EVAL_OUTPUT_LIMITS },
  memoryLimitBytes: 32 * 1024 * 1024,
  maxCells: 50,
  maxToolCalls: 50,
  maxCodeBytes: 64 * 1024,
  maxPreludeBytes: 16 * 1024,
  approvalTtlMs: 60_000,
  allowedRoots: [],
  envPassthrough: { names: [], prefixes: [] },
  toolPolicy: {
    enabled: false,
    allowedTools: [],
    requireApproval: true,
    readOnly: true,
    allowNetwork: false,
    allowCommands: false,
    maxCalls: 50,
  },
};
