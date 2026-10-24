/**
 * 官方 token 计数端点的请求层
 *
 * 承担端点地址规整、请求构造、限流闸、超时执行与响应解析，
 * 与过滤规则、降级策略解耦，便于单独校验。
 */

/** 官方端点接口版本 */
export const ANTHROPIC_COUNT_TOKENS_API_VERSION = '2023-06-01';

/** 内容块的二进制与文档源 */
export interface AnthropicCountSource {
  /** 源类型（base64 / url / file 等） */
  type?: string;
  /** 其余源字段 */
  [key: string]: unknown;
}

/** 可计数的消息内容块 */
export interface AnthropicCountContentBlock {
  /** 块类型 */
  type: string;
  /** 文本内容 */
  text?: string;
  /** 二进制与文档源 */
  source?: AnthropicCountSource;
  /** 工具入参 */
  input?: unknown;
  /** 工具结果 */
  content?: unknown;
  /** 其余原样透传字段 */
  [key: string]: unknown;
}

/** 可计数的消息 */
export interface AnthropicCountMessage {
  /** 消息角色 */
  role: string;
  /** 消息内容（字符串或内容块数组） */
  content: string | readonly AnthropicCountContentBlock[];
}

/** 请求参数（与全局 fetch 入参结构兼容） */
export interface AnthropicFetchInit {
  /** 请求方法 */
  method: string;
  /** 请求头 */
  headers: Record<string, string>;
  /** 请求体 */
  body: string;
  /** 中止信号 */
  signal?: AbortSignal;
}

/** 响应替身（与全局 fetch 响应结构兼容） */
export interface AnthropicFetchResponse {
  /** 状态码 */
  status: number;
  /** 响应体文本 */
  text(): Promise<string>;
}

/** 可注入的请求实现（测试可用替身替换，不触网） */
export type AnthropicFetchImpl = (url: string, init: AnthropicFetchInit) => Promise<AnthropicFetchResponse>;

/** 失败分类 */
export type CountTokensFailureKind =
  | 'ok'
  | 'client-error'
  | 'rate-limited'
  | 'server-error'
  | 'network-error'
  | 'timeout'
  | 'invalid-response';

/** 执行结论 */
export interface CountTokensExecution {
  /** 是否成功取到 token 数 */
  success: boolean;
  /** token 数（成功时有效） */
  tokens: number;
  /** 失败分类 */
  kind: CountTokensFailureKind;
}

/** 默认请求实现（全局 fetch） */
export const defaultFetchImpl: AnthropicFetchImpl = (url, init) => globalThis.fetch(url, init);

/**
 * 规整官方计数端点地址
 *
 * 去掉末尾多余斜杠，避免出现双斜杠；已带版本段时不重复拼接版本段。
 */
export function buildCountTokensUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  if (/\/count_tokens$/.test(trimmed)) {
    return trimmed;
  }
  if (/\/v\d+[a-z0-9.]*$/i.test(trimmed)) {
    return `${trimmed}/messages/count_tokens`;
  }
  return `${trimmed}/v1/messages/count_tokens`;
}

/** 请求描述 */
export interface CountTokensRequest {
  /** 请求地址 */
  url: string;
  /** 请求头 */
  headers: Record<string, string>;
  /** 请求体 */
  body: string;
}

/** 请求构造参数 */
export interface CountTokensRequestParams {
  /** 端点根地址 */
  baseUrl: string;
  /** API Key */
  apiKey: string;
  /** 模型标识 */
  model: string;
  /** 已过滤的消息体 */
  messages: readonly AnthropicCountMessage[];
  /** 系统提示（与常规轮同源，参与官方计量） */
  system?: string;
  /** 工具定义（与常规轮同源，参与官方计量） */
  tools?: readonly unknown[];
}

/**
 * 构造官方计数请求
 */
export function buildCountTokensRequest(params: CountTokensRequestParams): CountTokensRequest {
  return {
    url: buildCountTokensUrl(params.baseUrl),
    headers: {
      'content-type': 'application/json',
      'x-api-key': params.apiKey,
      'anthropic-version': ANTHROPIC_COUNT_TOKENS_API_VERSION,
    },
    body: JSON.stringify({
      model: params.model,
      messages: params.messages,
      ...(params.system ? { system: params.system } : {}),
      ...(params.tools && params.tools.length > 0 ? { tools: params.tools } : {}),
    }),
  };
}

/**
 * 按状态码归类失败
 *
 * 4xx 归为端点或凭据问题（不可重试），429 归为限流，5xx 归为服务端错误。
 */
export function classifyCountTokensFailure(status: number): CountTokensFailureKind {
  if (status === 429) {
    return 'rate-limited';
  }
  if (status >= 500) {
    return 'server-error';
  }
  if (status >= 400) {
    return 'client-error';
  }
  return 'invalid-response';
}

/**
 * 解析响应中的 input_tokens
 *
 * 缺失或非法一律返回 null，由调用方判定失败。
 */
export function parseInputTokens(payload: string): number | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(payload);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) {
    return null;
  }
  const value = (parsed as Record<string, unknown>).input_tokens;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return null;
  }
  return Math.floor(value);
}

/**
 * 创建限流闸
 *
 * 同一后端实例内串行排队，保证两次请求的发起时刻间隔不小于最小间隔；
 * 并发调用共享同一闸，后到者依次等待。
 */
export function createRateLimiter(minIntervalMs: number): () => Promise<void> {
  let tail: Promise<void> = Promise.resolve();
  let lastStartAt = 0;
  return () => {
    const slot = tail.then(async () => {
      const waitMs = Math.max(0, lastStartAt + minIntervalMs - Date.now());
      if (waitMs > 0) {
        await new Promise<void>((resolve) => {
          setTimeout(resolve, waitMs);
        });
      }
      lastStartAt = Date.now();
    });
    tail = slot.then(
      () => undefined,
      () => undefined,
    );
    return slot;
  };
}

/**
 * 发起计数请求并解析响应
 *
 * 超时通过 AbortController 触发，请求结束（含失败）都会清理定时器；
 * 任何异常都归类为失败结论，不向上抛出未分类异常。
 */
export async function executeCountTokensRequest(
  request: CountTokensRequest,
  fetchImpl: AnthropicFetchImpl,
  timeoutMs: number,
): Promise<CountTokensExecution> {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  try {
    const response = await fetchImpl(request.url, {
      method: 'POST',
      headers: request.headers,
      body: request.body,
      signal: controller.signal,
    });
    if (response.status < 200 || response.status >= 300) {
      return { success: false, tokens: 0, kind: classifyCountTokensFailure(response.status) };
    }
    const tokens = parseInputTokens(await response.text());
    if (tokens === null) {
      return { success: false, tokens: 0, kind: 'invalid-response' };
    }
    return { success: true, tokens, kind: 'ok' };
  } catch {
    return { success: false, tokens: 0, kind: timedOut ? 'timeout' : 'network-error' };
  } finally {
    clearTimeout(timer);
  }
}
