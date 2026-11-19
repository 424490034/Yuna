/**
 * Predict 本地策略核心：默认关闭、引擎/方法校验、超时与令牌/上下文边界、失败回退原因。
 * 仅做纯计算，不启动 daemon、不访问网络。
 */

import type {
  PredictEngine,
  PredictFallbackResult,
  PredictFailureReason,
  PredictPolicy,
  PredictPolicyOptions,
  PredictPolicyOverrides,
  PredictRequest,
  PredictRequestEvaluation,
} from './predictTypes';

export type {
  PredictEngine,
  PredictFallbackResult,
  PredictFailureReason,
  PredictPolicy,
  PredictPolicyOptions,
  PredictPolicyOverrides,
  PredictRequest,
  PredictRequestEvaluation,
} from './predictTypes';

/** 默认超时（毫秒） */
export const DEFAULT_TIMEOUT_MS = 5_000;

/** 超时下界（毫秒） */
export const MIN_TIMEOUT_MS = 100;

/** 超时硬上限（毫秒） */
export const HARD_TIMEOUT_MS = 30_000;

/** 默认最大令牌数 */
export const DEFAULT_MAX_TOKENS = 256;

/** 令牌数下界 */
export const MIN_MAX_TOKENS = 1;

/** 令牌数硬上限 */
export const HARD_MAX_TOKENS = 1_024;

/** 默认最大上下文字符数 */
export const DEFAULT_MAX_CONTEXT_CHARS = 4_000;

/** 上下文字符数下界 */
export const MIN_MAX_CONTEXT_CHARS = 64;

/** 上下文字符数硬上限 */
export const HARD_MAX_CONTEXT_CHARS = 16_384;

/** 本地限定恒为 true */
const LOCAL_ONLY = true;

/** 可回退的基础引擎 */
const FALLBACK_ENGINE: PredictEngine = 'ngram';

/**
 * 将可选数值收敛到 [min, max] 的整数区间。
 * @param value 原始值
 * @param fallback 缺省值
 * @param min 下界
 * @param max 上界
 * @returns 收敛后的整数
 */
function clampInt(value: number | undefined, fallback: number, min: number, max: number): number {
  if (value === undefined || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, Math.floor(value)));
}

/**
 * 归一化引擎名，auto 与 apple 按平台解析。
 * @param value 原始引擎名
 * @param platform 运行平台
 * @returns 解析后的引擎（非法为 null）
 */
function normalizePredictEngine(value: string | undefined, platform: string): PredictEngine | null {
  /** 归一化引擎名 */
  const normalized = (value ?? 'auto').trim().toLowerCase();
  if (normalized.length === 0 || normalized === 'auto' || normalized === 'ngram') {
    return 'ngram';
  }
  if (normalized === 'smollm') {
    return 'smollm';
  }
  if (normalized === 'apple') {
    return platform === 'darwin' ? 'apple' : 'ngram';
  }
  return null;
}

/**
 * 解析 Predict 生效策略。
 * @param overrides 策略覆盖项
 * @param options 策略解析选项
 * @returns 收敛后的生效策略
 */
export function resolvePredictPolicy(
  overrides?: PredictPolicyOverrides,
  options: PredictPolicyOptions = {},
): PredictPolicy {
  /** 运行平台 */
  const platform = options.platform ?? process.platform;
  return {
    // info 只有显式 true 才启用
    enabled: overrides?.enabled === true,
    // info 本地限定不可被覆盖关闭
    localOnly: LOCAL_ONLY,
    method: normalizePredictEngine(overrides?.method, platform) ?? FALLBACK_ENGINE,
    timeoutMs: clampInt(overrides?.timeoutMs, DEFAULT_TIMEOUT_MS, MIN_TIMEOUT_MS, HARD_TIMEOUT_MS),
    maxTokens: clampInt(overrides?.maxTokens, DEFAULT_MAX_TOKENS, MIN_MAX_TOKENS, HARD_MAX_TOKENS),
    maxContextChars: clampInt(
      overrides?.maxContextChars,
      DEFAULT_MAX_CONTEXT_CHARS,
      MIN_MAX_CONTEXT_CHARS,
      HARD_MAX_CONTEXT_CHARS,
    ),
  };
}

/**
 * 评估一次预测请求是否可执行。
 * @param policy 生效策略
 * @param request 预测请求
 * @param options 策略解析选项
 * @returns 请求评估结果
 */
export function evaluatePredictRequest(
  policy: PredictPolicy,
  request: PredictRequest,
  options: PredictPolicyOptions = {},
): PredictRequestEvaluation {
  /** 请求令牌上限 */
  const maxTokens = Math.min(
    policy.maxTokens,
    clampInt(request.maxTokens, policy.maxTokens, MIN_MAX_TOKENS, HARD_MAX_TOKENS),
  );
  /** 基础评估结果 */
  const base: PredictRequestEvaluation = {
    allowed: false,
    method: policy.method,
    timeoutMs: policy.timeoutMs,
    maxTokens,
    maxContextChars: policy.maxContextChars,
    reason: null,
    fallback: null,
  };
  // info 未启用时拒绝且不提供回退
  if (!policy.enabled) {
    return { ...base, reason: 'disabled' };
  }
  // info 请求指定引擎必须合法
  if (request.method !== undefined) {
    /** 请求引擎解析结果 */
    const requested = normalizePredictEngine(request.method, options.platform ?? process.platform);
    if (!requested) {
      return { ...base, reason: 'invalid-method', fallback: FALLBACK_ENGINE };
    }
    base.method = requested;
  }
  // info 上下文必须为有限非负值且不超过策略上限
  if (
    !Number.isFinite(request.contextChars) ||
    request.contextChars < 0 ||
    request.contextChars > policy.maxContextChars
  ) {
    return { ...base, reason: 'context-exceeded', fallback: FALLBACK_ENGINE };
  }
  return { ...base, allowed: true };
}

/**
 * 根据失败原因解析回退引擎。
 * @param policy 生效策略
 * @param reason 失败原因
 * @returns 回退判定结果
 */
export function resolvePredictFallback(policy: PredictPolicy, reason: PredictFailureReason): PredictFallbackResult {
  // info 关闭状态不提供任何回退
  if (!policy.enabled || reason === 'disabled') {
    return { fallback: null, reason: 'disabled' };
  }
  return { fallback: FALLBACK_ENGINE, reason };
}
