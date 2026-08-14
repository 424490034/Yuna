import { AiRuntimeError } from './types';
import { aiLogger } from '../../logger';

/** AI SDK 错误可能携带的 HTTP 结构化字段（类型安全替代 as any） */
interface HttpErrorFields {
  statusCode?: number;
  status?: number;
  retryAfter?: number | string;
  retry_after?: number | string;
}

/** 从 Error 对象中安全提取 HTTP 结构化字段 */
function extractHttpFields(error: unknown): HttpErrorFields {
  if (error instanceof Error) {
    const record = error as unknown as Record<string, unknown>;
    return {
      statusCode: typeof record.statusCode === 'number' ? record.statusCode : undefined,
      status: typeof record.status === 'number' ? record.status : undefined,
      retryAfter: typeof record.retryAfter === 'number' || typeof record.retryAfter === 'string' ? record.retryAfter : undefined,
      retry_after: typeof record.retry_after === 'number' || typeof record.retry_after === 'string' ? record.retry_after : undefined,
    };
  }
  return {};
}

// info 从 Error 对象中提取 HTTP 状态码
function extractStatusCode(error: unknown): number | undefined {
  const fields = extractHttpFields(error);
  if (typeof fields.statusCode === 'number') return fields.statusCode;
  if (typeof fields.status === 'number') return fields.status;
  return undefined;
}

// info 从 Error 对象中提取 Retry-After 头（ms）
function extractRetryAfterMs(error: unknown): number | undefined {
  const fields = extractHttpFields(error);
  const retryAfter = fields.retryAfter ?? fields.retry_after;
  if (typeof retryAfter === 'number') return retryAfter * 1000;
  if (typeof retryAfter === 'string') {
    const parsed = parseInt(retryAfter, 10);
    if (!isNaN(parsed)) return parsed * 1000;
  }
  return undefined;
}

// info 对 streamChat 中的异常进行分类和包装
// info 优先使用 HTTP 状态码分类，回退到文本匹配
export function classifyStreamError(
  error: unknown,
  elapsed: number,
): never {
  aiLogger.error(
    `[AiRuntimeCore] 流式对话失败: elapsed=${elapsed}ms, error=${String(error)}`,
  );

  if (error instanceof AiRuntimeError) {
    throw error;
  }

  const errorMsg =
    error instanceof Error ? error.message : String(error);
  const statusCode = extractStatusCode(error);
  const retryAfterMs = extractRetryAfterMs(error);

  // info 按 HTTP 状态码分类（结构化，优先级高于文本匹配）
  if (statusCode === 429) {
    throw new AiRuntimeError(
      'AIRUNTIME_RATE_LIMITED',
      'AI 请求过于频繁，请稍后重试',
      errorMsg,
      true,
      429,
      retryAfterMs,
    );
  }

  if (statusCode === 401 || statusCode === 403) {
    throw new AiRuntimeError(
      'AIRUNTIME_UNAUTHORIZED',
      'AI 服务认证失败，请检查 API Key',
      errorMsg,
      false,
      statusCode,
    );
  }

  // info 5xx 服务端错误可重试
  if (statusCode && statusCode >= 500 && statusCode < 600) {
    throw new AiRuntimeError(
      'AIRUNTIME_SERVER_ERROR',
      'AI 服务暂时不可用，请稍后重试',
      errorMsg,
      true,
      statusCode,
      retryAfterMs,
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
    throw new AiRuntimeError(
      'AIRUNTIME_NETWORK_ERROR',
      'AI 调用超时，请检查网络后重试',
      errorMsg,
      true,
    );
  }

  if (
    errorMsg.includes('rate') ||
    errorMsg.includes('Rate')
  ) {
    throw new AiRuntimeError(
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
    throw new AiRuntimeError(
      'AIRUNTIME_UNAUTHORIZED',
      'AI 服务认证失败，请检查 API Key',
      errorMsg,
    );
  }

  throw new AiRuntimeError(
    'AIRUNTIME_TOOL_CALL_FAILED',
    'AI 调用失败，请重试',
    errorMsg,
  );
}
