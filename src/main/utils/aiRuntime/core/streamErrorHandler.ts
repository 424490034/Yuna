import { AiRuntimeError } from './types';
import { aiLogger } from '../../logger';
import { getHeadersFromError, getRetryAfterMsFromHeaders } from './retryAfterCore';
import { extractQuotaResetMs } from './fetchRetryQuotaCore';

/** AI SDK 错误可能携带的 HTTP 结构化字段（类型安全替代 as any） */
interface HttpErrorFields {
  statusCode?: number;
  status?: number;
  retryAfter?: number | string;
  retry_after?: number | string;
  // info B-P2-11: 毫秒单位 Retry-After（AiRuntimeError 等内部错误使用）
  retryAfterMs?: number;
}

// info 从 Error 对象中提取 HTTP 结构化字段
function extractHttpFields(error: unknown): HttpErrorFields {
  // info 兼容非 Error 的结构化对象（如从 error chunk 重建的 {message, statusCode} 伪错误）
  const record =
    error instanceof Error
      ? (error as unknown as Record<string, unknown>)
      : error && typeof error === 'object'
        ? (error as Record<string, unknown>)
        : undefined;
  if (!record) {
    return {};
  }
  return {
    statusCode: typeof record.statusCode === 'number' ? record.statusCode : undefined,
    status: typeof record.status === 'number' ? record.status : undefined,
    retryAfter: typeof record.retryAfter === 'number' || typeof record.retryAfter === 'string' ? record.retryAfter : undefined,
    retry_after: typeof record.retry_after === 'number' || typeof record.retry_after === 'string' ? record.retry_after : undefined,
    retryAfterMs: typeof record.retryAfterMs === 'number' ? record.retryAfterMs : undefined,
  };
}

// info 从 Error 对象中提取 HTTP 状态码
function extractStatusCode(error: unknown): number | undefined {
  const fields = extractHttpFields(error);
  if (typeof fields.statusCode === 'number') return fields.statusCode;
  if (typeof fields.status === 'number') return fields.status;
  return undefined;
}

// info 提取可参与配额解析的响应体文本（body / responseBody / message）
function extractErrorBodyText(error: unknown): string | undefined {
  if (error instanceof Error) {
    const record = error as unknown as Record<string, unknown>;
    const body = record.body ?? record.responseBody ?? record.responseText;
    if (typeof body === 'string' && body) return body;
    return error.message;
  }
  if (error && typeof error === 'object') {
    const record = error as Record<string, unknown>;
    const body = record.body ?? record.responseBody ?? record.responseText ?? record.message;
    if (typeof body === 'string' && body) return body;
  }
  return typeof error === 'string' ? error : undefined;
}

// info 从 Error 对象中提取 Retry-After 头（ms）
// info 来源优先级：结构化字段 → 响应头（retry-after-ms / Retry-After / x-ratelimit-reset*）→ 错误体配额文案
function extractRetryAfterMs(error: unknown): number | undefined {
  const fields = extractHttpFields(error);
  // info B-P2-11: 毫秒字段直接透传（与 retry-enhanced 口径一致，无需二次换算）
  if (typeof fields.retryAfterMs === 'number' && fields.retryAfterMs > 0) {
    return fields.retryAfterMs;
  }
  const retryAfter = fields.retryAfter ?? fields.retry_after;
  if (typeof retryAfter === 'number') return retryAfter * 1000;
  if (typeof retryAfter === 'string') {
    const parsed = parseInt(retryAfter, 10);
    if (!isNaN(parsed)) return parsed * 1000;
  }
  // info 响应头来源：五类头部取最大值（含时区无关的绝对重置戳换算）
  const headerMs = getRetryAfterMsFromHeaders(getHeadersFromError(error));
  if (headerMs !== undefined) return headerMs;
  // info 错误体配额文案：reset after / Please retry in / retryDelay / 绝对重置戳等
  return extractQuotaResetMs(extractErrorBodyText(error));
}

// info 纯分类（无副作用、不抛出）：错误 → 分类后的 AiRuntimeError
// info 分支优先级：HTTP 状态码优先，回退文本匹配（formatLlmSdkError 分类语义）
function buildClassifiedError(error: unknown): AiRuntimeError {
  if (error instanceof AiRuntimeError) {
    return error;
  }

  // info 兼容非 Error 的结构化对象：有 message 字段则取用（如从 error chunk 重建的伪错误）
  const messageOf =
    error && typeof error === 'object' && typeof (error as { message?: unknown }).message === 'string'
      ? (error as { message: string }).message
      : undefined;
  const errorMsg = error instanceof Error ? error.message : (messageOf ?? String(error));
  const statusCode = extractStatusCode(error);
  const retryAfterMs = extractRetryAfterMs(error);

  // info 按 HTTP 状态码分类（结构化，优先级高于文本匹配）
  if (statusCode === 429) {
    return new AiRuntimeError(
      'AIRUNTIME_RATE_LIMITED',
      'AI 请求过于频繁，请稍后重试',
      errorMsg,
      true,
      429,
      retryAfterMs,
    );
  }

  if (statusCode === 401 || statusCode === 403) {
    return new AiRuntimeError(
      'AIRUNTIME_UNAUTHORIZED',
      'AI 服务认证失败，请检查 API Key',
      errorMsg,
      false,
      statusCode,
    );
  }

  // info 5xx 服务端错误可重试
  if (statusCode && statusCode >= 500 && statusCode < 600) {
    return new AiRuntimeError(
      'AIRUNTIME_SERVER_ERROR',
      'AI 服务暂时不可用，请稍后重试',
      errorMsg,
      true,
      statusCode,
      retryAfterMs,
    );
  }

  // info B-P2-10: 明确的 4xx 状态码（非 429/401/403）直接分类为永久性参数错误，
  // info 避免消息含 timeout/rate 等关键词时被下方文本匹配误分类为网络错误
  if (statusCode && statusCode >= 400 && statusCode < 500) {
    return new AiRuntimeError(
      'AIRUNTIME_BAD_REQUEST',
      `AI 请求被拒绝（HTTP ${statusCode}）`,
      errorMsg,
      false,
      statusCode,
    );
  }

  // info 回退到文本匹配（兼容无状态码的错误，如 DNS/网络错误）
  if (
    errorMsg.includes('timeout') ||
    errorMsg.includes('ETIMEDOUT') ||
    errorMsg.includes('ECONNRESET') ||
    errorMsg.includes('ECONNREFUSED') ||
    errorMsg.includes('ENOTFOUND') ||
    errorMsg.includes('fetch failed')
  ) {
    return new AiRuntimeError(
      'AIRUNTIME_NETWORK_ERROR',
      'AI 调用超时，请检查网络后重试',
      errorMsg,
      true,
    );
  }

  // info overloaded（Anthropic 529 过载等文本形态）归服务端错误可重试（5xx 可重试覆盖语义）
  if (errorMsg.includes('overloaded') || errorMsg.includes('Overloaded')) {
    return new AiRuntimeError(
      'AIRUNTIME_SERVER_ERROR',
      'AI 服务暂时不可用，请稍后重试',
      errorMsg,
      true,
    );
  }

  if (
    errorMsg.includes('rate') ||
    errorMsg.includes('Rate')
  ) {
    return new AiRuntimeError(
      'AIRUNTIME_RATE_LIMITED',
      'AI 请求过于频繁，请稍后重试',
      errorMsg,
      true,
    );
  }

  if (
    errorMsg.includes('unauthorized') ||
    errorMsg.includes('Unauthorized')
  ) {
    return new AiRuntimeError(
      'AIRUNTIME_UNAUTHORIZED',
      'AI 服务认证失败，请检查 API Key',
      errorMsg,
    );
  }

  return new AiRuntimeError(
    'AIRUNTIME_TOOL_CALL_FAILED',
    'AI 调用失败，请重试',
    errorMsg,
  );
}

// info 对 streamChat 中的异常进行分类和包装
// info 优先使用 HTTP 状态码分类，回退到文本匹配
// info context 用于日志描述（流式/非流式调用），默认保持原语义
export function classifyStreamError(
  error: unknown,
  elapsed: number,
  context = '流式对话失败',
): never {
  aiLogger.error(
    `[AiRuntimeCore] ${context}: elapsed=${elapsed}ms, error=${String(error)}`,
  );

  throw buildClassifiedError(error);
}

/**
 * 非抛出版错误描述（主进程侧 formatLlmSdkError 友好化语义）：
 * 分类错误 → 用户可读中文消息 + 结构化字段，供事件推送路径（不抛出场景）复用
 */
export function describeStreamError(error: unknown): {
  message: string;
  code: string;
  retryable?: boolean;
  statusCode?: number;
  /** 上游原始错误详情（供事件透传与界面展开，与日志同源） */
  detail?: string;
} {
  const classified = buildClassifiedError(error);
  return {
    message: classified.message,
    code: classified.code,
    retryable: classified.retryable,
    statusCode: classified.statusCode,
    detail: classified.detail,
  };
}
