/**
 * Predict 共享类型：策略、请求、评估与回退结果。
 * 全部为纯数据类型，不包含 daemon 或网络能力。
 */

/** 可用预测引擎 */
export type PredictEngine = 'ngram' | 'smollm' | 'apple';

/** 预测失败原因 */
export type PredictFailureReason =
  | 'disabled'
  | 'invalid-method'
  | 'timeout'
  | 'context-exceeded'
  | 'engine-unavailable'
  | 'engine-error';

/** Predict 生效策略 */
export interface PredictPolicy {
  /** 是否启用（默认关闭） */
  enabled: boolean;
  /** 是否仅本地执行（恒为 true） */
  localOnly: boolean;
  /** 生效引擎 */
  method: PredictEngine;
  /** 单次请求超时（毫秒） */
  timeoutMs: number;
  /** 单次请求最大令牌数 */
  maxTokens: number;
  /** 单次请求最大上下文字符数 */
  maxContextChars: number;
}

/** Predict 策略覆盖项 */
export interface PredictPolicyOverrides {
  /** 是否启用 */
  enabled?: boolean;
  /** 引擎或方法名 */
  method?: string;
  /** 超时（毫秒） */
  timeoutMs?: number;
  /** 最大令牌数 */
  maxTokens?: number;
  /** 最大上下文字符数 */
  maxContextChars?: number;
}

/** 策略解析选项 */
export interface PredictPolicyOptions {
  /** 运行平台（用于 apple 引擎判定） */
  platform?: string;
}

/** 预测请求 */
export interface PredictRequest {
  /** 上下文字符数 */
  contextChars: number;
  /** 期望最大令牌数 */
  maxTokens?: number;
  /** 请求指定引擎 */
  method?: string;
}

/** 预测请求评估结果 */
export interface PredictRequestEvaluation {
  /** 是否允许执行 */
  allowed: boolean;
  /** 生效引擎 */
  method: PredictEngine;
  /** 单次请求超时（毫秒） */
  timeoutMs: number;
  /** 实际最大令牌数 */
  maxTokens: number;
  /** 最大上下文字符数 */
  maxContextChars: number;
  /** 拒绝原因 */
  reason: PredictFailureReason | null;
  /** 回退引擎 */
  fallback: PredictEngine | null;
}

/** 回退判定结果 */
export interface PredictFallbackResult {
  /** 回退引擎（无可用回退时为 null） */
  fallback: PredictEngine | null;
  /** 回退原因 */
  reason: PredictFailureReason;
}
