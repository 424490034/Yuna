// info API Key 校验骨架：对真实端点发起最小请求，失败抛出带状态码的错误
// info 仅供凭据门控后调用；绝不把网络失败伪装成校验通过

// info fetch 注入签名
export type OmpValidationFetch = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

// info 校验错误（携带 HTTP 状态码）
export class OmpApiKeyValidationError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'OmpApiKeyValidationError';
  }
}

// info 通用校验选项
interface OmpValidationBase {
  // info Provider 展示名
  provider: string;
  // info 待校验凭据
  apiKey: string;
  // info 端点地址
  baseUrl: string;
  // info 取消信号
  signal?: AbortSignal;
  // info fetch 注入
  fetchImpl?: OmpValidationFetch;
  // info 超时（缺省 15s）
  timeoutMs?: number;
}

// info OpenAI 兼容 chat 校验选项
export interface OmpOpenAICompatibleValidationOptions extends OmpValidationBase {
  // info 校验模型
  model: string;
  // info max token 字段名
  maxTokensField?: 'max_tokens' | 'max_completion_tokens';
  // info max token 数（缺省 1）
  maxTokens?: number;
  // info 模型无权限视为通过（部分网关按 plan 限制）
  tolerateModelDenied?: boolean;
}

// info Anthropic 兼容 messages 校验选项
export interface OmpAnthropicCompatibleValidationOptions extends OmpValidationBase {
  // info 校验模型
  model: string;
}

// info 模型列表端点校验选项
export interface OmpModelsEndpointValidationOptions extends OmpValidationBase {
  // info 模型列表 URL
  modelsUrl: string;
  // info 额外请求头（可惰性求值）
  headers?: Readonly<Record<string, string>> | (() => Readonly<Record<string, string>> | undefined);
}

// info 缺省校验超时
const DEFAULT_VALIDATION_TIMEOUT_MS = 15_000;

// info 组合调用方信号与超时信号
function resolveValidationSignal(
  signal: AbortSignal | undefined,
  timeoutMs: number,
): AbortSignal {
  const timeout = AbortSignal.timeout(timeoutMs);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

// info 去掉 Anthropic baseUrl 末尾的 /v1（后续统一拼 /v1/messages）
function normalizeAnthropicBaseUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  return trimmed.endsWith('/v1') ? trimmed.slice(0, -3) : trimmed;
}

// info 读取错误响应文本（读取失败不掩盖状态码）
async function readErrorDetails(response: Response): Promise<string> {
  try {
    return (await response.text()).trim();
  } catch {
    return '';
  }
}

// info 构造校验失败错误
async function createValidationError(
  provider: string,
  response: Response,
): Promise<OmpApiKeyValidationError> {
  const details = await readErrorDetails(response);
  const message = details
    ? `${provider} API key validation failed (${response.status}): ${details}`
    : `${provider} API key validation failed (${response.status})`;
  return new OmpApiKeyValidationError(message, response.status);
}

// info 读取额外请求头（支持惰性函数）
function resolveHeaders(
  headers: OmpModelsEndpointValidationOptions['headers'],
): Readonly<Record<string, string>> | undefined {
  return typeof headers === 'function' ? headers() : headers;
}

// info 校验 OpenAI 兼容 chat/completions 凭据
export async function validateOmpOpenAICompatibleApiKey(
  options: OmpOpenAICompatibleValidationOptions,
): Promise<void> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const response = await fetchImpl(`${options.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${options.apiKey}`,
    },
    body: JSON.stringify({
      model: options.model,
      messages: [{ role: 'user', content: 'ping' }],
      [options.maxTokensField ?? 'max_tokens']: options.maxTokens ?? 1,
      temperature: 0,
    }),
    signal: resolveValidationSignal(
      options.signal,
      options.timeoutMs ?? DEFAULT_VALIDATION_TIMEOUT_MS,
    ),
  });
  if (response.ok) {
    return;
  }
  const details = await readErrorDetails(response);
  if (
    options.tolerateModelDenied &&
    response.status === 401 &&
    details.includes('invalid_model')
  ) {
    return;
  }
  throw await createValidationError(options.provider, response);
}

// info 校验 Anthropic 兼容 messages 凭据
export async function validateOmpAnthropicCompatibleApiKey(
  options: OmpAnthropicCompatibleValidationOptions,
): Promise<void> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const baseUrl = normalizeAnthropicBaseUrl(options.baseUrl);
  const response = await fetchImpl(`${baseUrl}/v1/messages`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'anthropic-version': '2023-06-01',
      'x-api-key': options.apiKey,
    },
    body: JSON.stringify({
      model: options.model,
      messages: [{ role: 'user', content: 'ping' }],
      max_tokens: 1,
    }),
    signal: resolveValidationSignal(
      options.signal,
      options.timeoutMs ?? DEFAULT_VALIDATION_TIMEOUT_MS,
    ),
  });
  if (response.ok) {
    return;
  }
  throw await createValidationError(options.provider, response);
}

// info 通过模型列表端点校验凭据（避免模型级权限影响校验结论）
export async function validateOmpApiKeyAgainstModelsEndpoint(
  options: OmpModelsEndpointValidationOptions,
): Promise<void> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const response = await fetchImpl(options.modelsUrl, {
    method: 'GET',
    headers: {
      ...resolveHeaders(options.headers),
      Authorization: `Bearer ${options.apiKey}`,
    },
    signal: resolveValidationSignal(
      options.signal,
      options.timeoutMs ?? DEFAULT_VALIDATION_TIMEOUT_MS,
    ),
  });
  if (response.ok) {
    return;
  }
  throw await createValidationError(options.provider, response);
}
