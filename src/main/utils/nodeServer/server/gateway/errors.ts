/**
 * info API Gateway 路径感知错误处理
 *
 * 根据请求路径选择对应的方言错误信封：
 * - /v1/messages → Anthropic 格式
 * - /v1/chat/completions → OpenAI 格式
 * - 其他 → REST 格式
 *
 * 参考：Cherry Studio apiGateway/errors.ts
 */

// info 网关错误上下文
interface GatewayErrorContext {
  code: string;
  error: unknown;
  status: (code: number, body: unknown) => unknown;
  path?: string;
}

// info 提取错误信息（状态码、消息、类型）
// info 安全地从任意错误对象中提取信息，不泄露 AI-SDK 内部细节（stack、url、requestBody等）
function extractError(error: unknown): {
  status?: number;
  message?: string;
  type?: string;
} {
  if (error === null || typeof error !== 'object') return {};
  const e = error as {
    status?: number;
    statusCode?: number;
    message?: string;
    error?: { type?: string; message?: string };
  };
  const status =
    typeof e.status === 'number'
      ? e.status
      : typeof e.statusCode === 'number'
        ? e.statusCode
        : undefined;
  // 优先使用结构化提供者消息，其次使用 error 自身的 message
  const message =
    typeof e.error?.message === 'string'
      ? e.error.message
      : typeof e.message === 'string'
        ? e.message
        : undefined;
  const type = typeof e.error?.type === 'string' ? e.error.type : undefined;
  return { status, message, type };
}

// info 安全消息 — 生产环境不泄露内部错误详情
// info 参考：Cherry Studio safeMessage（status 驱动，生产环境 gated）
function safeMessage(
  status: number | undefined,
  message: string | undefined,
): string {
  const fallback = 'Internal server error';
  // 有提供者状态码（真实 HTTP 错误）→ 其消息可以透传
  if (status !== undefined)
    return message && message.length > 0 ? message : fallback;
  // 无状态码（内部错误）→ 生产环境返回通用消息
  return message && message.length > 0 ? message : fallback;
}

// info Anthropic 方言错误信封
function anthropicEnvelope(type: string, message: string) {
  return { type: 'error' as const, error: { type, message } };
}

// info OpenAI 方言错误信封
function openaiEnvelope(type: string, message: string, code: string) {
  return { error: { message, type, code } };
}

// info REST 错误信封
function restEnvelope(code: string, message: string) {
  return { error: { code, message } };
}

// info Anthropic 错误处理器
function anthropicErrorHandler({ code, error, status }: GatewayErrorContext) {
  if (code === 'VALIDATION') {
    return status(
      400,
      anthropicEnvelope('invalid_request_error', 'Invalid request parameters'),
    );
  }
  if (code === 'NOT_FOUND') {
    return status(404, anthropicEnvelope('not_found_error', 'Not found'));
  }

  const { status: errorStatus, message } = extractError(error);
  const statusCode = errorStatus ?? 500;
  const errorType =
    statusCode === 401 || statusCode === 403
      ? 'authentication_error'
      : statusCode === 429
        ? 'rate_limit_error'
        : statusCode >= 500
          ? 'api_error'
          : 'invalid_request_error';

  return status(
    statusCode,
    anthropicEnvelope(errorType, safeMessage(errorStatus, message)),
  );
}

// info OpenAI 错误处理器
function openaiErrorHandler({ code, error, status }: GatewayErrorContext) {
  if (code === 'VALIDATION') {
    return status(
      400,
      openaiEnvelope(
        'invalid_request_error',
        'Invalid request parameters',
        'invalid_parameters',
      ),
    );
  }
  if (code === 'NOT_FOUND') {
    return status(
      404,
      openaiEnvelope('not_found_error', 'Not found', 'not_found'),
    );
  }

  const { status: errorStatus, message } = extractError(error);
  const statusCode = errorStatus ?? 500;
  const { type, code: errorCode } =
    statusCode === 401
      ? { type: 'authentication_error', code: 'invalid_api_key' }
      : statusCode === 403
        ? { type: 'forbidden_error', code: 'forbidden' }
        : statusCode === 429
          ? { type: 'rate_limit_error', code: 'rate_limit_exceeded' }
          : statusCode >= 500
            ? { type: 'server_error', code: 'internal_error' }
            : { type: 'invalid_request_error', code: 'bad_request' };

  return status(
    statusCode,
    openaiEnvelope(type, safeMessage(errorStatus, message), errorCode),
  );
}

// info REST 错误处理器
function restErrorHandler({ code, error: _error, status }: GatewayErrorContext) {
  if (code === 'VALIDATION') {
    return status(
      422,
      restEnvelope('VALIDATION_ERROR', 'Invalid request parameters'),
    );
  }
  if (code === 'NOT_FOUND') {
    return status(404, restEnvelope('NOT_FOUND', 'Not found'));
  }
  if (code === 'PARSE') {
    return status(400, restEnvelope('BAD_REQUEST', 'Malformed request body'));
  }
  // info 不泄露内部错误详情给客户端
  return status(
    500,
    restEnvelope('INTERNAL_SERVER_ERROR', 'Internal server error'),
  );
}

// info 根据路径选择方言
function dialectForPath(path: string): 'anthropic' | 'openai' | 'openai-responses' | 'rest' {
  if (path.startsWith('/v1/messages')) return 'anthropic';
  if (path.startsWith('/v1/chat/')) return 'openai';
  if (path.startsWith('/v1/responses')) return 'openai-responses';
  return 'rest';
}

/**
 * info 网关错误处理入口
 *
 * 根据请求路径自动选择对应的方言错误格式。
 */
export function handleGatewayError(ctx: GatewayErrorContext): unknown {
  const dialect = dialectForPath(ctx.path ?? '/');
  switch (dialect) {
    case 'anthropic':
      return anthropicErrorHandler(ctx);
    case 'openai':
    case 'openai-responses':
      return openaiErrorHandler(ctx);
    default:
      return restErrorHandler(ctx);
  }
}

/**
 * info 构建流式错误帧（SSE 格式）
 * 支持 anthropic / openai / openai-responses 三种格式
 */
export function buildStreamErrorFrame(outputFormat: 'anthropic' | 'openai' | 'openai-responses', error: unknown): string {
  const { message } = extractError(error);
  const errorMessage = message ?? 'Stream error';

  if (outputFormat === 'anthropic') {
    const envelope = anthropicEnvelope('api_error', errorMessage);
    return `event: error\ndata: ${JSON.stringify(envelope)}\n\n`;
  }
  if (outputFormat === 'openai-responses') {
    // info Responses 流使用命名事件，type: 'error' 是事件判别器
    return `event: error\ndata: ${JSON.stringify({ type: 'error', code: 'server_error', message: errorMessage })}\n\n`;
  }
  const envelope = openaiEnvelope('server_error', errorMessage, 'internal_error');
  return `data: ${JSON.stringify(envelope)}\n\n`;
}
