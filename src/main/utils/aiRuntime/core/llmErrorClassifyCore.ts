/**
 * llmErrorClassifyCore — provider 错误细分分类与退避映射纯核心
 * 1. 把 429/5xx 等粗粒度错误细分为额度耗尽/限流/并发上限/容量不足/服务端错误
 * 2. 按细分原因给出差异化退避（并发上限短退避、额度耗尽直接快速失败）
 * 3. 中英文错误文案均覆盖（国内 provider 的中文额度文案是常见形态）
 */

// info Chromium 网络栈瞬态判定（白名单 + 家族兜底，与 isRetryableTransportError 同口径单一事实源）
import { isChromiumTransientNetError } from './networkErrorCopy';
import { parseGoogleRpcRateLimitReason } from './googleRpcErrorCore';
import { buildRpcEnvelopeText } from './inBandStreamErrorCore';
import { getHeadersFromError, getRetryAfterMsFromHeaders, getShouldRetryFromError } from './retryAfterCore';
import { getZeroRateLimitHeader } from './fetchRetryQuotaCore';
import {
  decideTransportRetryDelayMs,
  TRANSPORT_RETRY_MAX_DELAY_MS,
} from './transportRetryPolicyCore';

/** 限流/额度类错误细分原因 */
export type RateLimitReason =
  | 'QUOTA_EXHAUSTED'
  | 'RATE_LIMIT_EXCEEDED'
  | 'CONCURRENT_LIMIT'
  | 'MODEL_CAPACITY_EXHAUSTED'
  | 'SERVER_ERROR'
  | 'UNKNOWN';

/** 额度耗尽退避基线（30 分钟，实际调用方会快速失败，不真正等待） */
const QUOTA_EXHAUSTED_BACKOFF_MS = 30 * 60 * 1000;
/** 每分钟级限流退避（30s，窗口自愈） */
const RATE_LIMIT_EXCEEDED_BACKOFF_MS = 30 * 1000;
/** 并发上限退避（5s，短等待即可重试） */
const CONCURRENT_LIMIT_BACKOFF_MS = 5 * 1000;
/** 模型容量不足退避基线（45s）与抖动幅度（±15s，防惊群） */
const MODEL_CAPACITY_BASE_MS = 45 * 1000;
const MODEL_CAPACITY_JITTER_MS = 30 * 1000;
/** 服务端错误退避（20s） */
const SERVER_ERROR_BACKOFF_MS = 20 * 1000;

/** 中文额度耗尽文案（使用/用量达到上限、额度/配额用尽、余额不足等） */
const CN_QUOTA_EXHAUSTED_PATTERN =
  /(?:使用|用量).{0,30}?上限|(?:额度|配额)已?(?:用|耗)(?:完|尽)|限额.{0,30}重置|余额不足/;
/** 中文瞬时速率上限文案（速率/频率/每分钟/并发达到上限，属可自愈限流而非额度耗尽） */
const CN_TRANSIENT_CAP_PATTERN =
  /速率.{0,30}上限|频率.{0,30}上限|每分钟.{0,30}上限|并发.{0,30}上限|使用.{0,30}(?:速率|频率|每分钟|并发).{0,30}上限/;
/** 中文节流通用文案 */
const CN_THROTTLE_PATTERN = /速率(?:限制|过快)|频率(?:过高|过快)|过于频繁|稍后[重再]试/;
/** 并发上限文案（要求「并发」附近存在真实上限信号，排除功能不支持类拒绝） */
const CONCURRENT_LIMIT_PATTERN =
  /\btoo many\s+concurren\w*\s+(?:requests?|invocations?)\b|\bconcurren\w*\b[^\n]{0,60}\b(?:limit|quota|exceed\w*|reach\w*)\b|\b(?:limit|quota|exceed\w*|reach\w*)\b[^\n]{0,60}\bconcurren\w*\b/i;
/** 账户级限流文案（overall/account/organization 附近的 rate limit） */
const ACCOUNT_RATE_LIMIT_PATTERN =
  /\baccount(?:'s)?\b[^\n]{0,80}\brate.?limit\b|\brate.?limit\b[^\n]{0,80}\baccount\b/i;
/** 订阅/套餐上限文案 */
const SUBSCRIPTION_CAP_PATTERN =
  /\b(?:subscription|plan|membership)\b[^\n]{0,80}\b(?:rate.?limits?|quota|cap)\b|\b(?:rate.?limits?|quota|cap)\b[^\n]{0,80}\b(?:subscription|plan|membership)\b/i;
/** 每分钟级瞬时限流（订阅上限判定时需排除） */
const TRANSIENT_INTERVAL_RATE_LIMIT_PATTERN = /\bper\s+(?:second|minute)\b/i;
/** 消费上限文案（spend limit/cap，注意排除 spending capacity 节流义） */
const SPEND_LIMIT_PATTERN = /spend(?:ing)?[\s_-]?(?:limit|cap)\b/i;
/** 余额/信用/充值类账单语义（充值或更换账号可解，非时钟窗口） */
const OUT_OF_CREDIT_PATTERN = /\bout of credit|\badd (?:more )?credit|\btop ?up\b/i;
const INSUFFICIENT_BALANCE_PATTERN = /insufficient.?balance/i;
/** 订阅权益墙（该账号无法服务该模型） */
const CREDITS_REQUIRED_PATTERN = /\busage credits are required\b|\bcredits_required\b/i;
const PREPAID_BALANCE_PATTERN =
  /\busage_pricing_required\b|\bprepaid balance\b[^\n]{0,40}\b(?:used up|exhausted|depleted)\b/i;
/** 402 账单语义（付款要求/账户停用/余额不足） */
const STATUS_402_BILLING_PATTERN =
  /\b(?:payment(?:\s+is)?[-_.\s]*required|deactivated_workspace|insufficient.?(?:balance|account.?funds))\b/i;
/** 文档锚点标注的每分钟 token 节流：虽有计费措辞，仍属瞬态 */
const DASHSCOPE_TOKEN_LIMIT_DOC_PATTERN = /error-code[^()\s]*#token-limit/i;
const DASHSCOPE_TOKEN_LIMIT_MESSAGE_PATTERN =
  /\byou exceeded your current quota, please check your plan and billing details\b/i;

/** 判定文案是否命中账单类上限（余额/信用/预付费/订阅权益/消费上限） */
export function isBillingCapText(message: string | undefined): boolean {
  if (!message) {
    return false;
  }
  return (
    OUT_OF_CREDIT_PATTERN.test(message) ||
    INSUFFICIENT_BALANCE_PATTERN.test(message) ||
    CREDITS_EXHAUSTED_PATTERN.test(message) ||
    CREDITS_REQUIRED_PATTERN.test(message) ||
    PREPAID_BALANCE_PATTERN.test(message) ||
    SPEND_LIMIT_PATTERN.test(message) ||
    ZERO_ALLOWANCE_PATTERN.test(message) ||
    /\binsufficient_quota\b/i.test(message)
  );
}
/** TPM/RPM 滚动窗口节流（分钟窗口自愈，不属额度耗尽） */
const TPM_RPM_THROTTLE_PATTERN =
  /\b(?:tpm|rpm)\b[^\n]{0,40}\b(?:exhaust\w*|exceed\w*|limit\w*|throttl\w*|reach\w*)\b|\b(?:exhaust\w*|exceed\w*|limit\w*|throttl\w*|reach\w*)\b[^\n]{0,40}\b(?:tpm|rpm)\b/i;
/** 通用额度耗尽英文文案 */
const USAGE_LIMIT_PATTERN =
  /usage.?limit|usage_limit_reached|usage_not_included|limit_reached|quota.?(?:exceeded|reached|insufficient)|insufficient.?(?:balance|quota)|balance.?exhausted|run out of credits|out of credits|exhausted your capacity|quota will reset|spending[- _]?limit|clinepass limit|free limit reached on model|access_terminated_error/i;
/** 预付费信用/余额耗尽文案（账户本地，可轮换兄弟凭据） */
const CREDITS_EXHAUSTED_PATTERN =
  /\b(?:exceed\w*|insufficient|not enough)\b[^\n]{0,40}\bcredits?\b|\bcredits?\b[^\n]{0,40}\b(?:exhausted|depleted)\b/i;
/** Google/Antigravity 长周期配额文案（先于容量分支判定） */
const LONG_QUOTA_WINDOW_PATTERN = /quota will reset|exhausted your capacity on this model/i;
/** gRPC 状态名：剥离后若无可分类文案，按容量不足短退避处理 */
const RESOURCE_EXHAUSTED_STATUS_PATTERN = /resource.?exhausted/gi;
/** 零额度通知（响应头显式声明 0，等待窗口无法恢复） */
const ZERO_ALLOWANCE_PATTERN = /\bx-ratelimit-limit(?:-[a-z0-9-]+)?:\s*0(?![\d.])/i;

/**
 * 构造零额度 429 的可读通知后缀，写入错误消息以便持久化轮次后仍能识别。
 * 该文案同时被额度分类、账单墙判定与流错误分类消费。
 * @param header 触发零额度的响应头名
 */
export function formatZeroAllowanceNotice(header: string): string {
  return `(${header}: 0 — 当前套餐未为该模型授予额度，请切换模型或升级套餐)`;
}

/**
 * 从错误信息解析限流/额度细分原因
 * 优先级：中文额度 > 并发上限 > 容量不足 > 账户级/订阅/消费上限 > 限流（含 TPM/RPM）> 通用额度 > 服务端错误 > 未知
 * @param errorMessage 原始错误文案（含 JSON body 时全文参与匹配）
 */
export function parseRateLimitReason(errorMessage: string): RateLimitReason {
  // info Google RPC 结构化细节优先于任何文案启发式
  const structured = parseGoogleRpcRateLimitReason(errorMessage);
  if (structured !== undefined) {
    return structured;
  }

  const lowerWithStatus = errorMessage.toLowerCase();
  const lower = lowerWithStatus.replace(RESOURCE_EXHAUSTED_STATUS_PATTERN, '');
  const hasResourceExhaustedStatus = lower !== lowerWithStatus;

  // info 长周期配额文案先于容量分支：quota will reset 是长等待信号，应轮换凭据
  // info 零额度头同样是不可等待的额度墙，其 body 常带限流措辞需优先归类
  if (LONG_QUOTA_WINDOW_PATTERN.test(errorMessage) || ZERO_ALLOWANCE_PATTERN.test(errorMessage)) {
    return 'QUOTA_EXHAUSTED';
  }

  // info 中文额度耗尽：排除速率/并发类瞬时上限，避免误判为额度耗尽导致快速失败
  if (CN_QUOTA_EXHAUSTED_PATTERN.test(errorMessage) && !CN_TRANSIENT_CAP_PATTERN.test(errorMessage)) {
    return 'QUOTA_EXHAUSTED';
  }

  if (CONCURRENT_LIMIT_PATTERN.test(errorMessage) || /并发.{0,20}上限/.test(errorMessage)) {
    return 'CONCURRENT_LIMIT';
  }

  if (lower.includes('capacity') || lower.includes('overloaded') || lower.includes('529') || lower.includes('503')) {
    return 'MODEL_CAPACITY_EXHAUSTED';
  }

  if (ACCOUNT_RATE_LIMIT_PATTERN.test(errorMessage)) {
    return 'QUOTA_EXHAUSTED';
  }

  if (SPEND_LIMIT_PATTERN.test(errorMessage)) {
    return 'QUOTA_EXHAUSTED';
  }

  if (
    SUBSCRIPTION_CAP_PATTERN.test(errorMessage) &&
    !TRANSIENT_INTERVAL_RATE_LIMIT_PATTERN.test(errorMessage)
  ) {
    return 'QUOTA_EXHAUSTED';
  }

  if (
    lower.includes('per minute') ||
    lower.includes('rate limit') ||
    lower.includes('too many requests') ||
    TPM_RPM_THROTTLE_PATTERN.test(errorMessage) ||
    CN_THROTTLE_PATTERN.test(errorMessage) ||
    // info 中文瞬时速率上限（额度分支已排除，此处归入可自愈限流）
    CN_TRANSIENT_CAP_PATTERN.test(errorMessage)
  ) {
    return 'RATE_LIMIT_EXCEEDED';
  }

  if (
    lower.includes('exhausted') ||
    lower.includes('quota') ||
    lower.includes('usage limit') ||
    USAGE_LIMIT_PATTERN.test(errorMessage) ||
    CREDITS_EXHAUSTED_PATTERN.test(errorMessage)
  ) {
    return 'QUOTA_EXHAUSTED';
  }

  if (lower.includes('500') || lower.includes('internal error') || lower.includes('internal server error')) {
    return 'SERVER_ERROR';
  }

  // info 裸 RESOURCE_EXHAUSTED 状态：无可分类文案时属容量不足（短退避可重试）
  if (hasResourceExhaustedStatus) {
    return 'MODEL_CAPACITY_EXHAUSTED';
  }

  return 'UNKNOWN';
}

/**
 * 按细分原因计算退避毫秒数
 * 容量不足附带随机抖动防惊群；未知原因保守按额度耗尽处理
 */
export function calculateRateLimitBackoffMs(reason: RateLimitReason): number {
  switch (reason) {
    case 'QUOTA_EXHAUSTED':
      return QUOTA_EXHAUSTED_BACKOFF_MS;
    case 'RATE_LIMIT_EXCEEDED':
      return RATE_LIMIT_EXCEEDED_BACKOFF_MS;
    case 'CONCURRENT_LIMIT':
      return CONCURRENT_LIMIT_BACKOFF_MS;
    case 'MODEL_CAPACITY_EXHAUSTED':
      return MODEL_CAPACITY_BASE_MS + Math.random() * MODEL_CAPACITY_JITTER_MS;
    case 'SERVER_ERROR':
      return SERVER_ERROR_BACKOFF_MS;
    default:
      return QUOTA_EXHAUSTED_BACKOFF_MS;
  }
}

/** 无信息量的状态码 body（仅状态数字/HTTP 框架词，无任何可分类文案） */
export function isOpaqueStatusBody(message: string): boolean {
  const cleaned = message
    .replace(/\b(?:429|402)\b/g, '')
    .replace(/\b(?:http|https|status|error|code|response|message)\b/gi, '');
  return (
    !/[a-z\d]{3,}/i.test(cleaned) &&
    !CN_QUOTA_EXHAUSTED_PATTERN.test(cleaned) &&
    !CN_TRANSIENT_CAP_PATTERN.test(cleaned) &&
    !CN_THROTTLE_PATTERN.test(cleaned)
  );
}

/** 额度/账单类错误的状态码（429 限流与 402 账单上限） */
export function isUsageLimitStatus(status: number | undefined): boolean {
  return status === 429 || status === 402;
}

/**
 * 判定是否「额度/账户受限」结果（应快速失败并提示，不做无意义重试）
 * 决策序：文案命中额度类 > 402 账单语义 > 429/402 状态 + 无信息 body 保守判定 > 429 状态 + 分类为额度耗尽
 * 并发上限与容量不足等瞬时类不在此列（走短退避重试）
 * @param status HTTP 状态码（缺失时仅依赖文案）
 * @param message 错误文案
 */
export function isUsageLimitOutcome(status: number | undefined, message: string | undefined): boolean {
  if (message) {
    // info 并发上限在非 402 状态下属可重试节流，不判额度
    const reason = parseRateLimitReason(message);
    if (reason === 'CONCURRENT_LIMIT' && status !== 402) {
      return false;
    }
    // info 账单专属文案（余额/预付费/消费上限）即使未被通用额度正则命中，也应快速失败
    if (reason === 'QUOTA_EXHAUSTED' || isBillingCapText(message)) {
      return true;
    }
  }
  if (status === 402) {
    // info 402 无文案或无信息 body 时保守判账单上限
    return !message || isOpaqueStatusBody(message) || parseRateLimitReason(message) !== 'MODEL_CAPACITY_EXHAUSTED';
  }
  if (!isUsageLimitStatus(status)) {
    return false;
  }
  if (!message || isOpaqueStatusBody(message)) {
    return true;
  }
  return parseRateLimitReason(message) === 'QUOTA_EXHAUSTED';
}

/** 额度上限类型（billing=充值可解，window=等待窗口重置） */
export type UsageLimitKind = 'billing' | 'window';

// info 判定 DashScope 类每分钟 token 节流（虽有计费措辞仍属瞬态）
function isPerMinuteTokenThrottle(message: string): boolean {
  return (
    DASHSCOPE_TOKEN_LIMIT_DOC_PATTERN.test(message) &&
    DASHSCOPE_TOKEN_LIMIT_MESSAGE_PATTERN.test(message)
  );
}

/** 判定额度上限是否为账单类（余额/信用/消费上限），而非时钟窗口 */
export function isBillingCapUsageLimit(
  status: number | undefined,
  message: string | undefined,
): boolean {
  if (message === undefined) return false;
  // info 并发上限在非 402 状态属可重试节流
  if (parseRateLimitReason(message) === 'CONCURRENT_LIMIT' && status !== 402) return false;
  if (isPerMinuteTokenThrottle(message)) return false;
  if (status === 402) {
    if (isOpaqueStatusBody(message)) return true;
    if (STATUS_402_BILLING_PATTERN.test(message)) return true;
    const reason = parseRateLimitReason(message);
    return reason === 'QUOTA_EXHAUSTED' || reason === 'CONCURRENT_LIMIT';
  }
  return isBillingCapText(message);
}

/**
 * 分类额度上限：非额度语义返回 undefined；账单类 billing，其余 window。
 */
export function classifyUsageLimitKind(
  status: number | undefined,
  message: string | undefined,
): UsageLimitKind | undefined {
  // info 账单措辞（余额/预付费/消费上限）即使未被通用额度文案命中，也属充值可解的账单上限
  if (isBillingCapUsageLimit(status, message)) {
    return 'billing';
  }
  return isUsageLimitOutcome(status, message) ? 'window' : undefined;
}

/** 从错误对象提取 HTTP 状态码（兼容 status/statusCode 两种字段） */
export function extractErrorStatus(e: unknown): number | undefined {
  if (!(e instanceof Error)) {
    return undefined;
  }
  const status = (e as { status?: unknown }).status ?? (e as { statusCode?: unknown }).statusCode;
  return typeof status === 'number' ? status : undefined;
}

/** 错误消息提取（非 Error 值转字符串） */
export function extractErrorMessage(e: unknown): string {
  if (e instanceof Error) {
    return e.message;
  }
  return typeof e === 'string' ? e : String(e);
}

/** 传输层退避上限（对话轮次内等待需有界，与步级重试策略封顶同源 10s） */
export const TRANSPORT_BACKOFF_CAP_MS = TRANSPORT_RETRY_MAX_DELAY_MS;

/**
 * 重试决策结果
 * retryable=false 时 delayMs 无意义；backoffMs 为建议等待时长（已按传输层上限收敛）
 */
export interface TransportRetryDecision {
  /** 是否值得重试 */
  retryable: boolean;
  /** 建议退避毫秒数 */
  delayMs: number;
  /** 细分原因（日志观测用） */
  reason: RateLimitReason | 'transport' | 'auth' | 'abort' | 'signed-content';
}

/** 认证失败文案（重试无意义；状态码 401/403 由字段判定，文案不匹配裸数字避免误伤） */
const AUTH_ERROR_PATTERN = /unauthorized|invalid api key|invalid_api_key|authentication|invalid oauth token/i;

/** Anthropic 签名内容拒绝文案：不可变 latest thinking 被修改 / 压缩内容签名不匹配 */
const IMMUTABLE_LATEST_THINKING_PATTERN =
  /(?:immutable|latest)[^\n]{0,60}(?:thinking|assistant message)[^\n]{0,60}(?:modified|changed|cannot|can't|must not)/i;
const COMPACTION_CONTENT_MISMATCH_PATTERN = /compaction_content_mismatch/i;
/** 文本内显式 400 状态（无结构化状态码时的兜底判定） */
const SIGNED_REJECTION_STATUS_TEXT_PATTERN = /\b400\b/;

/** 签名内容拒绝判定输入 */
export interface SignedContentRejectionInput {
  /** HTTP 状态码（仅 400 才算） */
  status?: number;
  /** 原始错误文案 */
  message?: string;
}

/**
 * 判定是否为 Anthropic 400 签名内容拒绝：
 * 同请求/换凭据/换模型/更短上下文都会复现，必须短路所有重试、回退与压缩。
 *
 * @param api 当前协议（仅 anthropic-messages 生效）
 * @param input 状态码与错误文案
 */
export function isSignedContentRejection(
  api: string | undefined,
  input: SignedContentRejectionInput,
): boolean {
  if (api !== 'anthropic-messages') {
    return false;
  }
  if (input.status !== undefined && input.status !== 400) {
    return false;
  }
  const text = input.message ?? '';
  if (input.status === undefined && !SIGNED_REJECTION_STATUS_TEXT_PATTERN.test(text)) {
    return false;
  }
  return (
    IMMUTABLE_LATEST_THINKING_PATTERN.test(text) ||
    COMPACTION_CONTENT_MISMATCH_PATTERN.test(text)
  );
}

/**
 * 传输层重试统一决策：把「是否重试 + 等多久」收口到单一纯函数
 * 优先级：用户中止（不重试）> 认证失败（不重试）> 额度/账户受限（不重试，快速失败）>
 * 传输类错误（沿用指数退避）> 限流细分（按原因差异化退避，受上限收敛）> 其余（不重试）
 * @param e 捕获到的错误
 * @param attempt 当前已失败次数（0 起）
 * @param api 当前协议（签名内容拒绝判定用；缺省不判定）
 */
export function decideTransportRetry(
  e: unknown,
  attempt: number,
  api?: string,
): TransportRetryDecision {
  // info 鸭子类型识别中止错误（Node 下 DOMException 不保证是 Error 子类）
  const abortName = (e as { name?: unknown } | null | undefined)?.name;
  if (abortName === 'AbortError') {
    return { retryable: false, delayMs: 0, reason: 'abort' };
  }
  const message = extractErrorMessage(e);
  const status = extractErrorStatus(e);
  // info Anthropic 400 签名内容拒绝：任何重试/回退/压缩都会复现，必须最先短路
  if (isSignedContentRejection(api, { status, message })) {
    return { retryable: false, delayMs: 0, reason: 'signed-content' };
  }
  // info 零额度响应头是套餐级额度墙：不等待窗口、不重放（header 未必进入持久化消息）
  if (status === 429 && getZeroRateLimitHeader(getHeadersFromError(e)) !== undefined) {
    return { retryable: false, delayMs: 0, reason: 'QUOTA_EXHAUSTED' };
  }
  // info 流内错误帧挂载的 RPC details 重建为 JSON 信封参与分类，不影响用户文案
  const rpcEnvelope = buildRpcEnvelopeText(e);
  const classifyText = rpcEnvelope ? `${message}\n${rpcEnvelope}` : message;

  // info 额度墙与认证墙优先于 x-should-retry：头不得让计费墙重放，也不得把认证失败置为可重试
  if (classifyUsageLimitKind(status, classifyText) !== undefined) {
    return { retryable: false, delayMs: 0, reason: 'QUOTA_EXHAUSTED' };
  }
  if (AUTH_ERROR_PATTERN.test(message) || status === 401 || status === 403) {
    return { retryable: false, delayMs: 0, reason: 'auth' };
  }

  // info 服务端建议重试时延：与步级重试策略同源，超过本地封顶时忽略回落本地退避
  const retryAfterMs = getRetryAfterMsFromHeaders(getHeadersFromError(e));

  // info 服务端显式 x-should-retry 压过其余状态码与文案启发式
  const shouldRetryVerdict = getShouldRetryFromError(e);
  if (shouldRetryVerdict !== undefined) {
    // info Retry-After 超本地封顶：normal 模式拒绝本次重试（不回落本地退避）
    const retryDecision = shouldRetryVerdict
      ? decideTransportRetryDelayMs(attempt + 1, retryAfterMs)
      : { retryable: false, delayMs: 0 };
    return {
      retryable: retryDecision.retryable,
      delayMs: retryDecision.delayMs,
      reason: 'transport',
    };
  }

  // info 传输类连接错误沿用指数退避（有界抖动），与既有行为保持一致；
  // info 补强 EPROTO/TLS 握手、520-524 网关抖动、MALFORMED_RESPONSE 后端故障判瞬态；
  // info Chromium net::ERR_* 判定与 isRetryableTransportError 同口径（白名单 + 家族兜底）
  const transportMatch =
    /ECONNRESET|ETIMEDOUT|ECONNREFUSED|EAI_AGAIN|ENOTFOUND|EPROTO|fetch failed|NetworkError|socket|premature close|connection reset|Connection error|tls handshake|Request timed out|timeout|\b(?:520|521|522|523|524)\b|\bMALFORMED_RESPONSE\b/i.test(
      message,
    ) || isChromiumTransientNetError(message);
  // info 显式 5xx/408/409 属瞬态服务端抖动，沿用既有指数退避（避免短抖动被拉长到分级退避的秒级等待）
  const transientStatus =
    typeof status === 'number' && ([408, 409].includes(status) || (status >= 500 && status <= 599));
  if (transportMatch || transientStatus) {
    const retryDecision = decideTransportRetryDelayMs(attempt + 1, retryAfterMs);
    return {
      retryable: retryDecision.retryable,
      delayMs: retryDecision.delayMs,
      reason: 'transport',
    };
  }

  // info 429 或文案命中细分原因：按原因差异化退避（并发 5s 短等待、限流/容量长退避受上限收敛）
  const reason: RateLimitReason =
    status === 429 || /resource.?exhausted/i.test(classifyText)
      ? parseRateLimitReason(classifyText)
      : 'UNKNOWN';
  if (status === 429 || reason !== 'UNKNOWN') {
    const resolved: RateLimitReason = reason === 'UNKNOWN' ? 'RATE_LIMIT_EXCEEDED' : reason;
    // info Retry-After 超本地封顶：normal 模式拒绝本次重试（不回落本地限流退避）
    if (retryAfterMs !== undefined && retryAfterMs > TRANSPORT_RETRY_MAX_DELAY_MS) {
      return { retryable: false, delayMs: 0, reason: resolved };
    }
    const rateDelayMs = Math.min(
      TRANSPORT_BACKOFF_CAP_MS,
      calculateRateLimitBackoffMs(resolved),
    );
    return {
      retryable: true,
      delayMs:
        retryAfterMs !== undefined && retryAfterMs > 0
          ? Math.ceil(retryAfterMs)
          : rateDelayMs,
      reason: resolved,
    };
  }

  return { retryable: false, delayMs: 0, reason: 'UNKNOWN' };
}
