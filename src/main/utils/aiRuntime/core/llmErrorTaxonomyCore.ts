/**
 * llmErrorTaxonomyCore — 05 轨错误限流分类扩展纯核心。
 *
 * 口径：
 * - 只做 05 需要的窄分类（overflow 按错误码、流态 429-529、模型级限流、日/周配额文案），
 *   不替代 01-core 的完整分类骨架，供上层按需消费；
 * - overflow 一律排除 429/402（限流/账单不得误判为上下文溢出）；
 * - request_too_large 仅在携带 token 超窗证据时判溢出；
 * - 流态 529 仅在无可见输出前上报，429 在文本已开始后仍上报。
 */

/** 流态错误细分种类 */
export type StreamStatusKind =
  | 'quota_billing'
  | 'quota_window'
  | 'rate_limit'
  | 'model_rate_limit'
  | 'concurrency_limit'
  | 'capacity_exhausted'
  | 'server_error'
  | 'auth_failed'
  | 'transport_transient'
  | 'unknown';

/** 溢出判定输入（优先结构化 code，token 证据辅助） */
export interface ContextOverflowEvidence {
  // info HTTP 状态码（429/402 直接否决）
  status?: number;
  // info provider 错误码（如 context_length_exceeded）
  code?: string;
  // info 已观测上下文 token
  contextTokens?: number;
  // info 模型上下文窗口
  contextWindow?: number;
}

/** 明确表示上下文窗口超限的错误码 */
const CONTEXT_OVERFLOW_CODES: ReadonlySet<string> = new Set([
  'context_length_exceeded',
  'model_context_window_exceeded',
  'context_window_exceeded',
  'prompt_too_long',
  'prompt_is_too_long',
  'string_above_max_length',
]);

/** 需额外 token 证据的错误码（裸状态不算溢出） */
const CONTEXT_OVERFLOW_CODES_NEED_EVIDENCE: ReadonlySet<string> = new Set([
  'request_too_large',
]);

/**
 * 网关请求体读取失败文案：部分 OpenAI 兼容网关以通用 400「read body failed」
 * 拒绝超大请求体且不带 token 数。仅在显式 400 时判上下文溢出——
 * 溢出恢复会收缩重试并跳过原样重放的 handoff，可收敛到网关真实上限。
 */
const REQUEST_BODY_READ_FAILURE_PATTERN = /\bread body failed\b/i;

/** 文案内的显式 400 状态（状态码未结构化时兜底识别） */
const MESSAGE_400_STATUS_PATTERN = /\b400\b/;

/** 模型级限流文案（只锁模型，不锁整登录） */
const MODEL_SCOPED_LIMIT_PATTERN =
  /\blimit\b[^\n]{0,40}\b(?:for|on)\s+(?:this|the)\s+model\b|\bthis\s+model'?s?\b[^\n]{0,40}\b(?:rate\s*)?limit\b|\bmodel[- ]specific\s+(?:rate\s*)?limit\b/i;

/** 日配额文案 */
const DAILY_QUOTA_PATTERN =
  /\btokens?\s+per\s+day\b|\brequests?\s+per\s+day\b|\bdaily\s+(?:usage\s+)?quota\b|\bper[- ]day\s+(?:quota|limit)\b|\breached\s+(?:today'?s?|this\s+day'?s?)\b[^\n]{0,40}\blimit\b/i;

/** 周配额文案 */
const WEEKLY_QUOTA_PATTERN =
  /\bweekly\s+(?:usage\s+)?quota\b|\bweek(?:ly)?'?s?\s+usage\s+quota\b|\bper[- ]week\s+(?:quota|limit)\b|\breached\s+(?:this|the)\s+week'?s?\b[^\n]{0,40}\blimit\b/i;

/** 判断值是否为有限数字 */
function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * 判定错误码/状态是否属于上下文溢出。
 *
 * @param evidence 结构化证据（状态码、错误码、token 数）
 * @returns 是否上下文溢出
 */
export function isContextOverflowByCode(
  evidence: ContextOverflowEvidence,
): boolean {
  // info 429/402 是限流/账单语义，永不判溢出
  if (evidence.status === 429 || evidence.status === 402) {
    return false;
  }
  const code =
    typeof evidence.code === 'string' ? evidence.code.trim().toLowerCase() : '';
  if (!code) {
    return false;
  }
  if (CONTEXT_OVERFLOW_CODES.has(code)) {
    return true;
  }
  if (CONTEXT_OVERFLOW_CODES_NEED_EVIDENCE.has(code)) {
    return (
      isFiniteNumber(evidence.contextTokens) &&
      isFiniteNumber(evidence.contextWindow) &&
      evidence.contextTokens > evidence.contextWindow
    );
  }
  return false;
}

/**
 * 判定是否为网关 400「read body failed」请求体读取拒绝（应判上下文溢出）。
 *
 * @param status HTTP 状态码（缺失时尝试从文案识别显式 400）
 * @param message 错误文案
 * @returns 是否命中
 */
export function isGatewayRequestBodyReadFailure(
  status: number | undefined,
  message: string | undefined,
): boolean {
  if (!message || !REQUEST_BODY_READ_FAILURE_PATTERN.test(message)) {
    return false;
  }
  // info 仅在显式 400 时判溢出：其他状态携带同样文案并非请求体过大
  if (status === 400) {
    return true;
  }
  return status === undefined && MESSAGE_400_STATUS_PATTERN.test(message);
}

/** 判定文案是否为模型级限流（只锁模型） */
export function isModelScopedLimitText(message: string | undefined): boolean {
  if (!message) {
    return false;
  }
  return MODEL_SCOPED_LIMIT_PATTERN.test(message);
}

/** 判定文案是否为日配额上限 */
export function isDailyQuotaCapText(message: string | undefined): boolean {
  if (!message) {
    return false;
  }
  return DAILY_QUOTA_PATTERN.test(message);
}

/** 判定文案是否为周配额上限 */
export function isWeeklyQuotaCapText(message: string | undefined): boolean {
  if (!message) {
    return false;
  }
  return WEEKLY_QUOTA_PATTERN.test(message);
}

/**
 * 按流态 HTTP 状态码与文案分类（429-529 重点覆盖）。
 *
 * @param status HTTP 状态码
 * @param message 可选错误文案（用于模型级限流细分）
 * @returns 流态细分种类
 */
export function classifyStreamStatus(
  status: number | undefined,
  message?: string,
): StreamStatusKind {
  switch (status) {
    case 402:
      return 'quota_billing';
    case 429:
      return isModelScopedLimitText(message) ? 'model_rate_limit' : 'rate_limit';
    case 401:
    case 403:
      return 'auth_failed';
    case 408:
    case 409:
    case 504:
      return 'transport_transient';
    case 500:
      return 'server_error';
    case 502:
    case 503:
    case 529:
      return 'capacity_exhausted';
    default:
      return 'unknown';
  }
}

/**
 * 判定流态错误是否应上报给用户。
 *
 * 429 在文本已开始后仍上报；529（overload）仅在无可见输出前上报。
 *
 * @param input 状态码与是否已有可见输出
 * @returns 是否上报
 */
export function shouldReportStreamStatus(input: {
  status: number | undefined;
  visibleOutput: boolean;
}): boolean {
  if (input.status === 529) {
    return !input.visibleOutput;
  }
  return true;
}
