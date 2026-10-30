// info 错误出口复用统一外发闸，避免客户端错误信息泄露运行期凭据
import { guardOutbound } from '../../aiRuntime/core/outboundGuardCore';

export type ErrorCode =
  | 'UNKNOWN'
  | 'NOT_FOUND'
  | 'INVALID_INPUT'
  | 'PERMISSION_DENIED'
  | 'NETWORK_ERROR'
  | 'TIMEOUT'
  | 'AUTH_ERROR'
  | 'RATE_LIMITED'
  | 'CONFLICT'
  | 'INTERNAL_ERROR';

export interface AppError extends Error {
  code: ErrorCode;
  statusCode?: number;
  details?: unknown;
  cause?: unknown;
}

export function createError(
  code: ErrorCode,
  message: string,
  options?: {
    statusCode?: number;
    details?: unknown;
    cause?: Error;
  },
): AppError {
  const error = new Error(message) as AppError;
  error.code = code;
  error.statusCode = options?.statusCode;
  error.details = options?.details;
  error.cause = options?.cause;

  return error;
}

export function isAppError(error: unknown): error is AppError {
  return (
    error instanceof Error &&
    'code' in error &&
    typeof (error as AppError).code === 'string'
  );
}

export function extractErrorCode(error: unknown): ErrorCode {
  if (isAppError(error)) {
    return error.code;
  }

  if (error instanceof Error) {
    const lowerMessage = error.message.toLowerCase();
    const name = error.name.toLowerCase();

    if (name.includes('notfound') || name.includes('enoent')) {
      return 'NOT_FOUND';
    }
    if (name.includes('timeout') || name.includes('etimedout')) {
      return 'TIMEOUT';
    }
    if (name.includes('network') || name.includes('econnrefused') || name.includes('econnreset')) {
      return 'NETWORK_ERROR';
    }
    if (name.includes('permission') || name.includes('eacces') || name.includes('eperm')) {
      return 'PERMISSION_DENIED';
    }
    if (name.includes('auth') || name.includes('unauthorized')) {
      return 'AUTH_ERROR';
    }
    if (name.includes('rate') || lowerMessage.includes('429')) {
      return 'RATE_LIMITED';
    }
    if (name.includes('conflict') || lowerMessage.includes('409')) {
      return 'CONFLICT';
    }
    if (name.includes('typeerror') || name.includes('validation')) {
      return 'INVALID_INPUT';
    }
    if (name.includes('internal')) {
      return 'INTERNAL_ERROR';
    }
  }

  return 'UNKNOWN';
}

export function isErrnoException(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && 'code' in error;
}

export function extractErrnoCode(error: unknown): string | undefined {
  if (isErrnoException(error)) {
    return error.code ?? undefined;
  }
  return undefined;
}

export function formatErrorMessage(error: unknown): string {
  if (typeof error === 'string') {
    return error;
  }

  if (isAppError(error)) {
    return `[${error.code}] ${error.message}`;
  }

  if (error instanceof Error) {
    return error.message;
  }

  // info 处理普通对象，提取 message 属性
  if (isRecord(error)) {
    if (typeof error.message === 'string') {
      return error.message;
    }
    // info 尝试 JSON 序列化
    try {
      return JSON.stringify(error);
    } catch {
      return '[object Object]';
    }
  }

  return String(error);
}

// info 类型守卫：检查是否为普通对象
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function formatUncaughtError(error: unknown): string {
  const lines: string[] = [];
  lines.push('Uncaught error:');
  lines.push(formatErrorMessage(error));

  if (isAppError(error) && error.details) {
    lines.push(`Details: ${JSON.stringify(error.details)}`);
  }

  if (error instanceof Error && error.stack) {
    lines.push('');
    lines.push('Stack trace:');
    lines.push(error.stack);
  }

  return lines.join('\n');
}

const SENSITIVE_PATTERNS = [
  /api[_-]?key/i,
  /secret[_-]?key/i,
  /password/i,
  /token/i,
  /bearer/i,
  /auth/i,
  /credential/i,
  /private[_-]?key/i,
  /access[_-]?key/i,
];

const SENSITIVE_VALUES = [
  'sk-',
  'eyJ', 
  'ghp_',
  'gho_',
  'github_pat_',
];

export function redactSensitiveInfo(input: string): string {
  let result = input;

  for (const pattern of SENSITIVE_PATTERNS) {
    result = result.replace(
      new RegExp(`${pattern.source}['":\\s=]+[^\\s'",}]+`, 'gi'),
      `$& [REDACTED]`,
    );
  }

  for (const value of SENSITIVE_VALUES) {
    if (result.toLowerCase().includes(value.toLowerCase())) {
      const index = result.toLowerCase().indexOf(value.toLowerCase());
      const prefix = result.slice(0, index);
      const suffix = result.slice(index + value.length);
      result = `${prefix}[REDACTED]${suffix}`;
    }
  }

  // info 再走统一外发闸，覆盖 GitHub/AWS/JWT/私钥等前缀凭据
  return guardOutbound({
    text: result,
    channel: 'error-report',
    policy: { defaultAction: 'redact' },
  }).text;
}

export function sanitizeErrorForClient(error: unknown): {
  message: string;
  code?: string;
} {
  const code = isAppError(error) ? error.code : extractErrorCode(error);
  const message = formatErrorMessage(error);

  const sanitizedMessage = redactSensitiveInfo(message);

  return {
    message: sanitizedMessage,
    code,
  };
}

export function isRetryableError(error: unknown): boolean {
  const code = extractErrorCode(error);

  return (
    code === 'NETWORK_ERROR' ||
    code === 'TIMEOUT' ||
    code === 'RATE_LIMITED' ||
    code === 'UNKNOWN'
  );
}

export function isAuthError(error: unknown): boolean {
  const code = extractErrorCode(error);
  return code === 'AUTH_ERROR' || code === 'PERMISSION_DENIED';
}

const CONTEXT_OVERFLOW_PATTERNS = [
  'request_too_large',
  'request exceeds the maximum size',
  'context length exceeded',
  'maximum context length',
  'prompt is too long',
  'exceeds model context window',
  'exceeds the context window',
  'context overflow:',
  'input tokens exceeds',
  'tokens exceeds the model',
  'model_context_window_exceeded',
  'stop reason: model_context_window_exceeded',
  // info 多 provider 溢出文案形态（证据登记，宽松前缀防漏报）
  'input is too long',
  'input token count',
  'reduce the length of the messages',
  'exceeds the available context size',
  'context window exceeds limit',
  'greater than the context length',
  'exceeded model token limit',
  'token limit exceeded',
  'too many tokens',
];

// info 国内网关中文溢出形态：上下文/对话/输入 与 超出/超限/过长/过大 共现才判定（裸词太宽会误伤配置类文案）
const CONTEXT_OVERFLOW_CN_RE =
  /(上下文|对话|输入|token|tokens)[^\n]{0,12}(超出|超限|过长|过大|超长|太长)|(超出|超限|过长|超长)[^\n]{0,8}(上下文|窗口|长度)/i;

const CONTEXT_OVERFLOW_HINT_RE =
  /context.*overflow|context window.*(too (?:large|long)|exceed|over|limit|max(?:imum)?|requested|sent|tokens)|prompt.*(too (?:large|long)|exceed|over|limit|max(?:imum)?)|(?:request|input).*(?:context|window|length|token).*(too (?:large|long)|exceed|over|limit|max(?:imum)?)/i;

const CONTEXT_WINDOW_TOO_SMALL_RE = /context window.*(too small|minimum is)/i;

const RATE_LIMIT_HINT_RE =
  /rate limit|too many requests|requests per (?:minute|hour|day)|quota|throttl|429\b/i;

export function isContextOverflowError(errorMessage?: string): boolean {
  if (!errorMessage) {
    return false;
  }
  const lower = errorMessage.toLowerCase();
  const hasRequestSizeExceeds = lower.includes('request size exceeds');
  const hasContextWindow =
    lower.includes('context window') ||
    lower.includes('context length') ||
    lower.includes('maximum context length');

  if (CONTEXT_OVERFLOW_PATTERNS.some((p) => lower.includes(p))) {
    return true;
  }

  // info 国内网关中文溢出形态（共现正则，见 CONTEXT_OVERFLOW_CN_RE）
  if (CONTEXT_OVERFLOW_CN_RE.test(errorMessage)) {
    return true;
  }

  if (hasRequestSizeExceeds && hasContextWindow) {
    return true;
  }

  if (lower.includes('413') && lower.includes('too large')) {
    return true;
  }

  return false;
}

export function isRateLimitErrorMessage(errorMessage?: string): boolean {
  if (!errorMessage) {
    return false;
  }
  return RATE_LIMIT_HINT_RE.test(errorMessage);
}

export function isLikelyContextOverflowError(errorMessage?: string): boolean {
  if (!errorMessage) {
    return false;
  }

  if (CONTEXT_WINDOW_TOO_SMALL_RE.test(errorMessage)) {
    return false;
  }

  if (isRateLimitErrorMessage(errorMessage)) {
    return false;
  }

  if (isContextOverflowError(errorMessage)) {
    return true;
  }

  return CONTEXT_OVERFLOW_HINT_RE.test(errorMessage);
}

export function formatContextOverflowMessage(): string {
  return (
    '上下文溢出：对话历史过长，已自动压缩。' +
    '如果问题持续，请尝试开启新会话或使用更大上下文的模型。'
  );
}

export function formatContextOverflowFatalMessage(): string {
  return (
    '上下文溢出：对话历史过长，压缩后仍超出限制。' +
    '请开启新会话或使用更大上下文的模型。'
  );
}

const COMPACTION_FAILURE_PATTERNS = [
  'compaction failed',
  'summarization failed',
  'failed to compact',
  'failed to summarize',
  'summary generation failed',
  'unable to generate summary',
];

export function isCompactionFailureError(errorMessage?: string): boolean {
  if (!errorMessage) {
    return false;
  }
  const lower = errorMessage.toLowerCase();
  return COMPACTION_FAILURE_PATTERNS.some((p) => lower.includes(p));
}

export function isPromptTooLargeError(errorMessage?: string): boolean {
  if (!errorMessage) {
    return false;
  }
  const lower = errorMessage.toLowerCase();
  return (
    lower.includes('prompt is too large') ||
    lower.includes('prompt too long') ||
    lower.includes('input too long') ||
    lower.includes('request size exceeds')
  );
}

export function formatCompactionFailureMessage(): string {
  return (
    '压缩失败：无法生成对话摘要。' +
    '请尝试开启新会话或减少对话历史。'
  );
}

/**
 * 故障转移错误原因类型
 * 参考 openclaw 的 FailoverReason 实现
 */
export type FailoverReason =
  | 'billing'
  | 'rate_limit'
  | 'overloaded'
  | 'auth'
  | 'auth_permanent'
  | 'timeout'
  | 'format'
  | 'model_not_found'
  | 'session_expired'
  | 'context_overflow'
  | 'provider_error'
  | 'network_error'
  | 'unknown';

/**
 * 故障转移错误类
 * 用于分类 AI 模型调用失败的原因，支持自动故障转移
 * 参考 openclaw 的 FailoverError 实现
 */
export class FailoverError extends Error {
  readonly reason: FailoverReason;
  readonly provider?: string;
  readonly model?: string;
  readonly profileId?: string;
  readonly status?: number;
  readonly code?: string;

  constructor(
    message: string,
    params: {
      reason: FailoverReason;
      provider?: string;
      model?: string;
      profileId?: string;
      status?: number;
      code?: string;
      cause?: unknown;
    },
  ) {
    super(message);
    this.name = 'FailoverError';
    this.reason = params.reason;
    this.provider = params.provider;
    this.model = params.model;
    this.profileId = params.profileId;
    this.status = params.status;
    this.code = params.code;
    // 存储 cause 以便后续访问
    if (params.cause !== undefined) {
      Object.defineProperty(this, 'cause', {
        value: params.cause,
        writable: false,
        enumerable: false,
        configurable: true,
      });
    }
  }

  /**
   * 获取 HTTP 状态码
   */
  getStatusCode(): number {
    if (this.status) {
      return this.status;
    }
    return resolveFailoverStatus(this.reason);
  }

  /**
   * 是否应该触发故障转移
   */
  shouldFailover(): boolean {
    // 上下文溢出不应该触发故障转移，因为所有模型都可能失败
    if (this.reason === 'context_overflow') {
      return false;
    }
    // 账单和认证错误不应该触发故障转移到其他模型
    if (this.reason === 'billing' || this.reason === 'auth' || this.reason === 'auth_permanent') {
      return false;
    }
    // session_expired 不应该触发故障转移
    if (this.reason === 'session_expired') {
      return false;
    }
    return true;
  }
}

/**
 * 根据故障转移原因获取 HTTP 状态码
 */
export function resolveFailoverStatus(reason: FailoverReason): number {
  switch (reason) {
    case 'billing':
      return 402;
    case 'rate_limit':
      return 429;
    case 'overloaded':
      return 503;
    case 'auth':
      return 401;
    case 'auth_permanent':
      return 403;
    case 'timeout':
      return 408;
    case 'format':
      return 400;
    case 'model_not_found':
      return 404;
    case 'session_expired':
      return 410;
    case 'context_overflow':
      return 400;
    default:
      return 500;
  }
}

/**
 * 判断是否为 FailoverError
 */
export function isFailoverError(err: unknown): err is FailoverError {
  return err instanceof FailoverError;
}

/**
 * 从 HTTP 状态码分类故障转移原因
 */
function classifyFailoverReasonFromHttpStatus(
  status: number | undefined,
  message: string,
): FailoverReason | null {
  if (!status) {
    return null;
  }
  switch (status) {
    case 401:
      return 'auth';
    case 402:
      return 'billing';
    case 403:
      return 'auth_permanent';
    case 404:
      return 'model_not_found';
    case 408:
      return 'timeout';
    case 410:
      return 'session_expired';
    case 429:
      return 'rate_limit';
    case 500:
      return 'provider_error';
    case 502:
    case 503:
    case 504:
      return 'overloaded';
    default:
      if (status >= 400 && status < 500 && message.toLowerCase().includes('rate')) {
        return 'rate_limit';
      }
      return null;
  }
}

/**
 * 从符号错误码分类故障转移原因
 * 例如：RESOURCE_EXHAUSTED, RATE_LIMIT 等
 */
function classifyFailoverReasonFromSymbolicCode(
  raw: string | undefined,
): FailoverReason | null {
  const normalized = raw?.trim().toUpperCase();
  if (!normalized) {
    return null;
  }
  switch (normalized) {
    case 'RESOURCE_EXHAUSTED':
    case 'RATE_LIMIT':
    case 'RATE_LIMITED':
    case 'RATE_LIMIT_EXCEEDED':
    case 'TOO_MANY_REQUESTS':
    case 'THROTTLED':
    case 'THROTTLING':
    case 'THROTTLINGEXCEPTION':
    case 'THROTTLING_EXCEPTION':
      return 'rate_limit';
    case 'OVERLOADED':
    case 'OVERLOADED_ERROR':
      return 'overloaded';
    case 'UNAUTHORIZED':
    case 'AUTHENTICATION_ERROR':
    case 'INVALID_API_KEY':
      return 'auth';
    case 'FORBIDDEN':
    case 'PERMISSION_DENIED':
      return 'auth_permanent';
    case 'NOT_FOUND':
    case 'MODEL_NOT_FOUND':
      return 'model_not_found';
    case 'TIMEOUT':
    case 'DEADLINE_EXCEEDED':
      return 'timeout';
    default:
      return null;
  }
}

/**
 * 从错误对象中提取 HTTP 状态码
 */
function getStatusCode(err: unknown): number | undefined {
  if (!err || typeof err !== 'object') {
    return undefined;
  }
  const candidate =
    (err as { status?: unknown }).status ??
    (err as { statusCode?: unknown }).statusCode;
  if (typeof candidate === 'number') {
    return candidate;
  }
  if (typeof candidate === 'string' && /^\d+$/.test(candidate)) {
    return Number(candidate);
  }
  return undefined;
}

/**
 * 从错误对象中提取错误码
 */
function getErrorCode(err: unknown): string | undefined {
  if (!err || typeof err !== 'object') {
    return undefined;
  }
  const directCode = (err as { code?: unknown }).code;
  if (typeof directCode === 'string') {
    const trimmed = directCode.trim();
    return trimmed || undefined;
  }
  return undefined;
}

/**
 * 从错误对象中提取错误消息
 */
function getErrorMessage(err: unknown): string {
  if (err instanceof Error) {
    return err.message || '';
  }
  if (typeof err === 'string') {
    return err;
  }
  if (err && typeof err === 'object') {
    const message = (err as { message?: unknown }).message;
    if (typeof message === 'string') {
      return message;
    }
  }
  return '';
}

/**
 * 从错误对象中提取 cause
 */
function getErrorCause(err: unknown): unknown {
  if (!err || typeof err !== 'object' || !('cause' in err)) {
    return undefined;
  }
  return (err as { cause?: unknown }).cause;
}

/**
 * 从错误链中查找属性
 */
function findErrorProperty<T>(
  err: unknown,
  reader: (candidate: unknown) => T | undefined,
  seen: Set<object> = new Set(),
): T | undefined {
  const direct = reader(err);
  if (direct !== undefined) {
    return direct;
  }
  if (!err || typeof err !== 'object') {
    return undefined;
  }
  if (seen.has(err)) {
    return undefined;
  }
  seen.add(err);
  const candidate = err as { error?: unknown; cause?: unknown };
  return (
    findErrorProperty(candidate.error, reader, seen) ??
    findErrorProperty(candidate.cause, reader, seen)
  );
}

/**
 * 从错误推断故障转移原因
 * 参考 openclaw 的 resolveFailoverReasonFromError 实现
 */
export function resolveFailoverReasonFromError(err: unknown): FailoverReason | null {
  if (isFailoverError(err)) {
    return err.reason;
  }

  const status = findErrorProperty(err, getStatusCode);
  const message = getErrorMessage(err);
  const statusReason = classifyFailoverReasonFromHttpStatus(status, message);
  if (statusReason) {
    return statusReason;
  }

  // 检查符号错误码（如 Google API 的 RESOURCE_EXHAUSTED）
  const symbolicCodeReason = classifyFailoverReasonFromSymbolicCode(
    findErrorProperty(err, getErrorCode),
  );
  if (symbolicCodeReason) {
    return symbolicCodeReason;
  }

  const code = (findErrorProperty(err, getErrorCode) ?? '').toUpperCase();
  // 网络错误码
  if (
    [
      'ETIMEDOUT',
      'ESOCKETTIMEDOUT',
      'ECONNRESET',
      'ECONNABORTED',
      'ECONNREFUSED',
      'ENETUNREACH',
      'EHOSTUNREACH',
      'EHOSTDOWN',
      'ENETRESET',
      'EPIPE',
      'EAI_AGAIN',
    ].includes(code)
  ) {
    return 'timeout';
  }

  // 递归检查 cause 链
  const cause = getErrorCause(err);
  if (cause && cause !== err) {
    const causeReason = resolveFailoverReasonFromError(cause);
    if (causeReason) {
      return causeReason;
    }
  }

  // 检查超时错误
  if (isTimeoutError(err)) {
    return 'timeout';
  }

  if (!message) {
    return null;
  }

  // 基于消息分类
  return classifyFailoverReason(message);
}

/**
 * 从错误消息分类故障转移原因
 */
function classifyFailoverReason(message: string): FailoverReason | null {
  const lower = message.toLowerCase();

  if (
    lower.includes('billing') ||
    lower.includes('quota') ||
    lower.includes('insufficient')
  ) {
    return 'billing';
  }
  if (
    lower.includes('rate limit') ||
    lower.includes('too many requests') ||
    lower.includes('throttl') ||
    lower.includes('429')
  ) {
    return 'rate_limit';
  }
  if (
    lower.includes('overload') ||
    lower.includes('capacity') ||
    lower.includes('temporarily unavailable')
  ) {
    return 'overloaded';
  }
  if (
    lower.includes('unauthorized') ||
    lower.includes('invalid api key') ||
    lower.includes('authentication failed') ||
    lower.includes('401')
  ) {
    return 'auth';
  }
  if (
    lower.includes('forbidden') ||
    lower.includes('permission denied') ||
    lower.includes('access denied') ||
    lower.includes('403')
  ) {
    return 'auth_permanent';
  }
  if (
    lower.includes('timeout') ||
    lower.includes('timed out') ||
    lower.includes('deadline exceeded')
  ) {
    return 'timeout';
  }
  if (
    lower.includes('model not found') ||
    lower.includes('does not exist') ||
    lower.includes('404')
  ) {
    return 'model_not_found';
  }
  if (isContextOverflowError(message)) {
    return 'context_overflow';
  }
  if (
    lower.includes('network') ||
    lower.includes('econnrefused') ||
    lower.includes('econnreset') ||
    lower.includes('enetwork')
  ) {
    return 'network_error';
  }
  if (lower.includes('session expired') || lower.includes('session not found')) {
    return 'session_expired';
  }
  if (lower.includes('invalid') || lower.includes('format') || lower.includes('400')) {
    return 'format';
  }

  return null;
}

/**
 * 超时错误正则匹配
 */
const ABORT_TIMEOUT_RE = /request was aborted|request aborted/i;

/**
 * 判断是否为超时错误
 */
export function isTimeoutError(err: unknown): boolean {
  if (!err) {
    return false;
  }
  if (err instanceof Error && err.name === 'TimeoutError') {
    return true;
  }
  const message = getErrorMessage(err);
  if (message && isTimeoutErrorMessage(message)) {
    return true;
  }
  if (err instanceof Error && err.name === 'AbortError') {
    if (message && ABORT_TIMEOUT_RE.test(message)) {
      return true;
    }
    const cause = getErrorCause(err);
    const reason = (err as { reason?: unknown }).reason;
    return isTimeoutError(cause) || isTimeoutError(reason);
  }
  return false;
}

/**
 * 判断消息是否为超时错误消息
 */
function isTimeoutErrorMessage(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes('timeout') ||
    lower.includes('timed out') ||
    lower.includes('deadline exceeded') ||
    lower.includes('etimedout') ||
    lower.includes('econnreset') ||
    lower.includes('econnrefused')
  );
}

/**
 * 描述故障转移错误
 */
export function describeFailoverError(err: unknown): {
  message: string;
  reason?: FailoverReason;
  status?: number;
  code?: string;
} {
  if (isFailoverError(err)) {
    return {
      message: err.message,
      reason: err.reason,
      status: err.status,
      code: err.code,
    };
  }
  const message = getErrorMessage(err) || String(err);
  return {
    message,
    reason: resolveFailoverReasonFromError(err) ?? undefined,
    status: findErrorProperty(err, getStatusCode),
    code: findErrorProperty(err, getErrorCode),
  };
}

/**
 * 将普通错误转换为 FailoverError
 * 参考 openclaw 的 coerceToFailoverError 实现
 */
export function coerceToFailoverError(
  error: unknown,
  context?: {
    provider?: string;
    model?: string;
    profileId?: string;
  },
): FailoverError | null {
  if (isFailoverError(error)) {
    return error;
  }

  const reason = resolveFailoverReasonFromError(error);
  if (!reason) {
    return null;
  }

  const message = getErrorMessage(error) || String(error);
  const status = findErrorProperty(error, getStatusCode) ?? resolveFailoverStatus(reason);
  const code = findErrorProperty(error, getErrorCode);

  return new FailoverError(message, {
    reason,
    provider: context?.provider,
    model: context?.model,
    profileId: context?.profileId,
    status,
    code,
    cause: error instanceof Error ? error : undefined,
  });
}

/**
 * 工具输入错误
 * 用于表示工具参数验证失败
 */
export class ToolInputError extends Error {
  readonly status: number = 400;
  readonly toolName?: string;
  readonly paramName?: string;

  constructor(
    message: string,
    options?: {
      toolName?: string;
      paramName?: string;
    },
  ) {
    super(message);
    this.name = 'ToolInputError';
    this.toolName = options?.toolName;
    this.paramName = options?.paramName;
  }
}

/**
 * 工具授权错误
 * 用于表示工具调用权限不足
 */
export class ToolAuthorizationError extends ToolInputError {
  override readonly status = 403;

  constructor(
    message: string,
    options?: {
      toolName?: string;
    },
  ) {
    super(message, options);
    this.name = 'ToolAuthorizationError';
  }
}

/**
 * 工具执行错误
 * 用于表示工具执行过程中的错误
 */
export class ToolExecutionError extends Error {
  readonly toolName: string;
  readonly cause?: unknown;

  constructor(
    toolName: string,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message);
    this.name = 'ToolExecutionError';
    this.toolName = toolName;
    this.cause = options?.cause;
  }
}

/**
 * 判断是否为工具错误
 * @param error 错误对象
 * @returns 是否为工具错误
 */
export function isToolError(error: unknown): boolean {
  return (
    error instanceof ToolInputError ||
    error instanceof ToolAuthorizationError ||
    error instanceof ToolExecutionError
  );
}
