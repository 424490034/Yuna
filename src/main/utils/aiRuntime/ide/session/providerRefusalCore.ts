/**
 * providerRefusalCore — provider 失败统一分类与会话拒绝标记（纯核心）
 *
 * 分类优先级（从高到低）：
 * 1. 显式 stopType=refusal/sensitive → 内容拒绝；
 * 2. 账单/额度不足（余额、信用、quota、402）→ 余额不足；
 * 3. 401/403 或鉴权文案 → 鉴权失败；
 * 4. 强内容安全文案 → 内容拒绝；
 * 5. 429 或瞬时限流文案 → 限流；
 * 6. 其余 → 未知。
 *
 * 只有内容拒绝的 isRefusal 为 true；普通网络、工具与未知错误不得被误判为拒绝。
 * 拒绝标记以会话 custom entry 载荷持久化，读取端可据此跳过历史回放。
 */

import {
  classifyUsageLimitKind,
  isBillingCapText,
  isSignedContentRejection,
  parseRateLimitReason,
} from '../../core/llmErrorClassifyCore';
import {
  buildReasoningRefusalTerminalMessage,
  isReasoningExtractionRefusal,
} from '../chat/reasoningRefusalRecoveryCore';

/** provider 失败大类 */
export type ProviderFailureKind =
  | 'rate_limit'
  | 'content_refusal'
  | 'signed_content_rejection'
  | 'auth_failure'
  | 'insufficient_balance'
  | 'unknown';

/** 分类输入 */
export interface ProviderFailureInput {
  /** 错误文案 */
  message?: string;
  /** 错误码 */
  code?: string;
  /** HTTP 状态码 */
  status?: number;
  /** 结束原因（stop/error/aborted 等） */
  stopReason?: string;
  /** 结束明细类型（refusal/sensitive 等） */
  stopType?: string;
  /** provider 给出的拒答分类 */
  category?: string;
  /** 显式额度不足标志 */
  quotaExceeded?: boolean;
  /** 当前协议（签名内容拒绝判定用；缺省不判定） */
  api?: string;
}

/** 分类结果 */
export interface ProviderFailureClassification {
  /** 失败大类 */
  kind: ProviderFailureKind;
  /** 是否为内容安全拒绝 */
  isRefusal: boolean;
  /** 是否可重试 */
  retryable: boolean;
  /** 是否额度/余额上限 */
  usageLimit: boolean;
  /** 稳定标签 */
  label: string;
  /** 可读说明 */
  message: string;
  /** 可执行建议 */
  suggestions: string[];
  /** 置信度（0~1） */
  confidence: number;
  /** provider 给出的拒答分类（可缺省） */
  category?: string;
}

/** 内容拒绝的显式结束明细类型 */
const REFUSAL_STOP_TYPES: ReadonlySet<string> = new Set(['refusal', 'sensitive']);

/** 强内容安全文案（不匹配裸 refused，避免把 connection refused 误判为拒绝） */
const CONTENT_REFUSAL_PATTERN =
  /(?:content|safety|moderation)[\s_-]*(?:polic(?:y|ies)|filter|violation|classification)|polic(?:y|ies)[\s_-]*violation|flagged\s+(?:by|as)|harmful\s+content|violates?[^\n]{0,30}(?:usage|content|safety)\s+polic|blocked[^\n]{0,30}(?:safety|content|moderation)|(?:内容|文本|输入)[^\n]{0,12}(?:安全|违规|审核|审查)|(?:安全|内容|敏感)[^\n]{0,12}(?:策略|政策|过滤|拦截)|违反[^\n]{0,12}(?:内容|安全|使用)政策|敏感内容/i;

/** 鉴权失败文案（不匹配通用 permission denied，避免与宿主权限问题混淆） */
const AUTH_FAILURE_PATTERN =
  /unauthorized|unauthenticated|invalid[\s_-]?(?:api[\s_-]?key|token|credential)|authentication[\s_-]?(?:failed|required|error)|api[\s_-]?key[^\n]{0,30}(?:invalid|expired|missing|not\s+found|disabled)|oauth[^\n]{0,20}(?:token|credential)[^\n]{0,20}(?:invalid|expired|revoked)|(?:鉴权|认证|授权)失败|未授权|密钥[^\n]{0,6}(?:无效|过期|缺失)|令牌[^\n]{0,6}(?:无效|过期)|登录[^\n]{0,6}(?:失效|过期)/i;

/** 瞬时限流文案（兜底 parseRateLimitReason 未覆盖的裸措辞） */
const RATE_LIMIT_TEXT_PATTERN =
  /rate[\s_-]?limit|too\s+many\s+requests|throttl|overloaded|限流|请求过于频繁|速率[^\n]{0,6}(?:限制|上限)|频率[^\n]{0,6}(?:过高|上限)/i;

/** 可归入限流的细分原因（额度与账单已在更前分支处理） */
const RATE_LIMIT_REASONS: ReadonlySet<string> = new Set([
  'RATE_LIMIT_EXCEEDED',
  'CONCURRENT_LIMIT',
  'MODEL_CAPACITY_EXHAUSTED',
]);

/** 构造内容拒绝结论 */
function contentRefusal(category?: string): ProviderFailureClassification {
  // info 推理抽取拒答：追加「本地交接新会话继续」建议，避免同模型反复重试
  const reasoningExtraction = isReasoningExtractionRefusal(category);
  return {
    kind: 'content_refusal',
    isRefusal: true,
    retryable: false,
    usageLimit: false,
    label: 'provider.content-refusal',
    message: '模型服务以内容安全策略拒绝了本次请求',
    suggestions: reasoningExtraction
      ? [
          '同模型重采样一次后仍被拒，请勿继续用相同请求重试',
          buildReasoningRefusalTerminalMessage(''),
        ]
      : ['调整或删除触发策略的内容后重发', '不要用相同请求重试，同一模型会再次拒绝'],
    confidence: 0.99,
    ...(category ? { category } : {}),
  };
}

/** 构造限流结论 */
function rateLimit(): ProviderFailureClassification {
  return {
    kind: 'rate_limit',
    isRefusal: false,
    retryable: true,
    usageLimit: false,
    label: 'provider.rate-limit',
    message: '模型端点触发限流，请求被暂时拒绝',
    suggestions: ['按指数退避等待后重试，并降低并发请求数'],
    confidence: 0.9,
  };
}

/** 构造鉴权失败结论 */
function authFailure(): ProviderFailureClassification {
  return {
    kind: 'auth_failure',
    isRefusal: false,
    retryable: false,
    usageLimit: false,
    label: 'provider.auth-failure',
    message: '模型端点鉴权失败，当前凭据不可用',
    suggestions: ['检查或刷新 API Key / OAuth 令牌，必要时切换账号后重试'],
    confidence: 0.95,
  };
}

/** 构造签名内容拒绝结论（同请求/同模型必然复现，禁止重试与回退） */
function signedContentRejection(): ProviderFailureClassification {
  return {
    kind: 'signed_content_rejection',
    isRefusal: false,
    retryable: false,
    usageLimit: false,
    label: 'provider.signed-content-rejection',
    message: '请求携带的思考/压缩内容签名与历史不匹配，服务端拒绝了本次请求',
    suggestions: [
      '不要用相同请求重试：同凭据/同模型/更短上下文都会再次被拒',
      '移除失效的思考签名或重新生成压缩摘要后再试',
    ],
    confidence: 0.99,
  };
}

/** 构造余额/额度不足结论 */
function insufficientBalance(): ProviderFailureClassification {
  return {
    kind: 'insufficient_balance',
    isRefusal: false,
    retryable: false,
    usageLimit: true,
    label: 'provider.insufficient-balance',
    message: '账户余额或可用额度不足，请求被服务端拒绝',
    suggestions: ['充值或更换额度充足的账号，或改用更小规格的模型'],
    confidence: 0.95,
  };
}

/** 构造未知结论（保留低置信度，不阻塞既有重试判定） */
function unknownFailure(): ProviderFailureClassification {
  return {
    kind: 'unknown',
    isRefusal: false,
    retryable: false,
    usageLimit: false,
    label: 'provider.unknown',
    message: 'provider 失败原因未识别',
    suggestions: ['检查模型名、鉴权、代理与端点配置后重试'],
    confidence: 0.3,
  };
}

/**
 * 判定 provider 失败大类。
 * @param input 失败上下文（文案、错误码、状态码、结束明细、额度标志）
 * @returns 统一分类结论
 */
export function classifyProviderFailure(
  input: ProviderFailureInput,
): ProviderFailureClassification {
  const text = `${input.message ?? ''} ${input.code ?? ''}`.trim();
  const stopType = (input.stopType ?? '').trim().toLowerCase();
  const category = input.category?.trim() || undefined;
  // 显式拒答明细优先级最高
  if (REFUSAL_STOP_TYPES.has(stopType)) {
    return contentRefusal(category);
  }
  // provider 显式给出推理抽取拒答分类：属内容拒绝（推理抽取被安全策略拦截）
  if (isReasoningExtractionRefusal(category)) {
    return contentRefusal(category);
  }
  // 签名内容拒绝先于账单/额度：夹带 quota 措辞也必须判签名拒绝，避免误触发回退/轮换
  if (
    input.api &&
    isSignedContentRejection(input.api, { status: input.status, message: text })
  ) {
    return signedContentRejection();
  }
  // 账单与额度上限优先于限流：同模型重试无法解决；裸 429 仍按瞬时限流处理
  const usageKind = classifyUsageLimitKind(input.status, text);
  const quotaReason = text ? parseRateLimitReason(text) : 'UNKNOWN';
  if (
    input.quotaExceeded === true ||
    isBillingCapText(text) ||
    usageKind === 'billing' ||
    (usageKind === 'window' && quotaReason === 'QUOTA_EXHAUSTED')
  ) {
    return insufficientBalance();
  }
  // 文案级内容拒绝优先于状态码：部分 provider 用 403 承载内容策略拒绝
  if (CONTENT_REFUSAL_PATTERN.test(text)) {
    return contentRefusal(category);
  }
  // 鉴权失败：状态码或强鉴权文案
  if (input.status === 401 || input.status === 403 || AUTH_FAILURE_PATTERN.test(text)) {
    return authFailure();
  }
  // 瞬时限流：429、可归入限流的细分原因或兜底文案
  if (
    input.status === 429 ||
    RATE_LIMIT_REASONS.has(quotaReason) ||
    RATE_LIMIT_TEXT_PATTERN.test(text)
  ) {
    return rateLimit();
  }
  return unknownFailure();
}

/**
 * 判定该分类是否禁止同模型自动重跑。
 * @param classification provider 失败分类
 */
export function shouldBlockSameModelRetry(
  classification: ProviderFailureClassification,
): boolean {
  return (
    classification.isRefusal ||
    classification.kind === 'auth_failure' ||
    classification.kind === 'insufficient_balance' ||
    classification.kind === 'signed_content_rejection'
  );
}
