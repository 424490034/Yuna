import { readEvalIdleTimeoutEnv, resolveEvalIdleTimeoutMs } from './evalLimitsCore';
import type { EvalPreludeBinding } from './evalPreludeHostCore';
import { toEvalToolPolicyOptions } from './evalSettingsCore';
import type { EvalSettings } from './evalSettingsCore';
import { createEvalResourceOptionsFromSettings } from './evalResourceCore';
import type { EvalSessionOptions, EvalSessionPythonOptions } from './evalSessionTypes';
import type { EvalApprovalCallback, EvalToolRegistry } from './evalToolBridgeTypes';
import { createEvalToolPolicy } from './evalToolPolicyCore';

// Eval 未启用错误
export class EvalSettingsDisabledError extends Error {
  constructor() {
    super('Eval 未启用，无法创建会话');
    this.name = 'EvalSettingsDisabledError';
  }
}

// 从设置创建会话的参数
export interface EvalSessionFromSettingsOptions {
  // 已解析的 Eval 设置
  settings: EvalSettings;
  // 工具注册表
  registry?: EvalToolRegistry;
  // 审批回调
  approval?: EvalApprovalCallback;
  // 相对路径基准目录
  baseDir?: string;
  // 前置代码
  prelude?: string;
  // 挂载的 prelude 能力
  preludes?: EvalPreludeBinding[];
  // 用户 prompt 文本：解析 help://eval/<name> 提及开启对应 prelude
  mentionText?: string;
  // 显式指定启用的 prelude 名称（优先于提及解析）
  preludeEnabledNames?: readonly string[];
  // 提及开启 prelude 时的可用性判定
  isPreludeAvailable?: (name: string) => boolean;
  // Python 专属选项
  python?: EvalSessionPythonOptions;
}

// 解析空闲阈值：环境变量优先于设置，并统一钳制到边界
export function resolveEvalSettingsIdleTimeoutMs(settings: EvalSettings): number {
  return resolveEvalIdleTimeoutMs(readEvalIdleTimeoutEnv() ?? settings.idleTimeoutMs);
}

// 合并设置与显式 Python 选项，显式透传白名单优先
function resolvePythonOptions(
  settings: EvalSettings,
  python: EvalSessionPythonOptions | undefined,
): EvalSessionPythonOptions {
  if (python?.envPassthrough) {
    return python;
  }
  return { ...python, envPassthrough: settings.envPassthrough };
}

// 将设置转换为会话启动选项
export function buildEvalSessionOptionsFromSettings(
  options: EvalSessionFromSettingsOptions,
): EvalSessionOptions {
  // 已解析的设置
  const { settings } = options;
  if (!settings.enabled) {
    throw new EvalSettingsDisabledError();
  }
  // 会话启动选项
  const sessionOptions: EvalSessionOptions = {
    language: settings.language,
    perCellTimeoutMs: settings.perCellTimeoutMs,
    idleTimeoutMs: resolveEvalSettingsIdleTimeoutMs(settings),
    totalBudgetMs: settings.totalBudgetMs,
    outputLimits: settings.outputLimits,
    memoryLimitBytes: settings.memoryLimitBytes,
    resources: createEvalResourceOptionsFromSettings(settings),
    prelude: options.prelude,
    preludes: options.preludes,
    mentionText: options.mentionText,
    preludeEnabledNames: options.preludeEnabledNames,
    isPreludeAvailable: options.isPreludeAvailable,
    python: resolvePythonOptions(settings, options.python),
  };
  if (options.registry) {
    sessionOptions.tools = {
      registry: options.registry,
      policy: createEvalToolPolicy(toEvalToolPolicyOptions(settings, options.baseDir)),
      approval: options.approval,
      approvalTtlMs: settings.approvalTtlMs,
    };
  }
  return sessionOptions;
}
