import type { EvalSettingsEnvPassthrough, EvalSettingsToolPolicy } from './evalSettingsCore';
import type { EvalOutputLimits } from './evalTypes';

// 设置校验错误代码
export type EvalSettingsErrorCode =
  | 'unknown-language'
  | 'unknown-setting'
  | 'invalid-limit'
  | 'invalid-setting'
  | 'unsafe-path';

// 设置校验错误
export class EvalSettingsValidationError extends Error {
  // 错误代码
  readonly code: EvalSettingsErrorCode;
  // 出错设置项
  readonly setting: string;

  constructor(code: EvalSettingsErrorCode, setting: string, message: string) {
    super(message);
    this.name = 'EvalSettingsValidationError';
    this.code = code;
    this.setting = setting;
  }
}

// 单次设置覆盖
export interface EvalSettingsOverrides {
  // 是否启用 Eval
  enabled?: boolean;
  // 会话语言
  language?: string;
  // 单单元格超时
  perCellTimeoutMs?: number;
  // 空闲超时阈值
  idleTimeoutMs?: number;
  // 会话总预算
  totalBudgetMs?: number;
  // 输出上限
  outputLimits?: Partial<EvalOutputLimits>;
  // JS 内存上限
  memoryLimitBytes?: number;
  // 最大单元格数量
  maxCells?: number;
  // 最大工具调用总数
  maxToolCalls?: number;
  // 最大代码字节数
  maxCodeBytes?: number;
  // 最大前置代码字节数
  maxPreludeBytes?: number;
  // 审批有效期
  approvalTtlMs?: number;
  // 允许访问的根目录
  allowedRoots?: string[];
  // 环境变量透传白名单
  envPassthrough?: Partial<EvalSettingsEnvPassthrough>;
  // 工具策略
  toolPolicy?: Partial<EvalSettingsToolPolicy>;
}

// 设置解析输入
export interface EvalSettingsResolveInput {
  // 持久化原始设置
  stored?: unknown;
  // 代码注入的设置补丁
  injected?: EvalSettingsOverrides;
  // 单次调用覆盖
  overrides?: EvalSettingsOverrides;
  // 相对路径基准目录
  baseDir?: string;
}
