// info HTTP 请求 trace 包装器
// info 同步自 cherry-studio src/main/ai/observability/httpTraceFetch.ts
// info 适配差异：
// info   - logger: @logger → ../logger (aiLogger)
// info   - KB 常量: @shared/utils/constants → 本地定义
// info   - TRACER_NAME: ./constants (yuan-platform 已有)
// info   - 其他 @ai-sdk/provider-utils / @opentelemetry/api 依赖路径相同
//
// info 功能：包装 fetch 函数，为每个 HTTP 请求生成 http.request span
// info  - 敏感 header 脱敏（authorization/x-api-key/cookie 等）
// info  - URL query 参数脱敏（key/api_key/token 等）
// info  - 请求/响应 body 截断（512KB 上限）
// info  - 响应流 tee 分流捕获（sdkBranch 给 SDK 用，captureBranch 后台累积用于 span）
// info  - 任何 trace 路径异常都不影响真实请求（fallback 到 untraced fetch）
import type { FetchFunction } from '@ai-sdk/provider-utils';
import { context, SpanStatusCode, trace, type Tracer } from '@opentelemetry/api';

import { aiLogger } from '../../logger';
import { TRACER_NAME } from './constants';

// info 字节单位常量
const KB = 1024;

/**
 * Soft cap on how much of a request/response body we capture into a span.
 * Compared against JS string `.length` (UTF-16 code units after decoding), not
 * raw byte length — an approximation that bounds span size without re-encoding
 * every chunk.
 */
export const MAX_BODY_BYTES = 512 * KB;

/**
 * Header names whose values are secrets or session identifiers. We never
 * record their real value into a span — they're replaced with `***`.
 */
const SENSITIVE_HEADER_KEYS = new Set([
  'authorization',
  'x-api-key',
  'api-key',
  'cookie',
  'set-cookie',
  'x-goog-api-key',
  'openai-organization',
  'openai-project',
  'anthropic-api-key',
]);

// info 一些 Provider 把 API Key 放在 query string 中（Gemini ?key=, 代理 ?api-key=）
// info 脱敏这些 key 防止密钥进入 NDJSON trace 文件
const SENSITIVE_QUERY_KEYS = new Set([
  'key',
  'api_key',
  'api-key',
  'apikey',
  'access_token',
  'token',
  'x-goog-api-key',
]);

export interface HttpTraceOptions {
  topicId?: string;
  modelName?: string;
  /** Injectable for tests; defaults to the shared yuan-platform tracer. */
  tracer?: Tracer;
  /** Per-body capture cap; defaults to {@link MAX_BODY_BYTES}. */
  maxBodyBytes?: number;
}

/**
 * Wrap a `fetch` so every provider HTTP call emits an `http.request` span
 * under the active context (the `ai.turn`/`doStream` span), capturing the
 * raw url, method, redacted headers, and truncated request/response bodies.
 *
 * Gated by the caller on trace preference — this is a debugging aid, not a
 * production code path. Sensitive headers are redacted and bodies are
 * truncated to {@link HttpTraceOptions.maxBodyBytes}.
 */
export function createHttpTraceFetch(
  innerFetch: FetchFunction,
  opts: HttpTraceOptions,
): FetchFunction {
  const tracer = opts.tracer ?? trace.getTracer(TRACER_NAME);
  const maxBodyBytes = opts.maxBodyBytes ?? MAX_BODY_BYTES;

  return async (input: RequestInfo | URL, init?: RequestInit) => {
    const span = tracer.startSpan('http.request', {}, context.active());
    // info 捕获请求元数据绝不能破坏真实请求
    // info 任何 url/header/body helper 抛错时，放弃 trace，回退到 untraced fetch
    try {
      if (opts.topicId) span.setAttribute('trace.topicId', opts.topicId);
      if (opts.modelName) span.setAttribute('trace.modelName', opts.modelName);
      span.setAttribute('tags', 'HTTP');

      const url = normalizeUrl(input);
      const method = normalizeMethod(input, init);
      span.setAttribute('http.url', redactUrl(url));
      span.setAttribute('http.method', method);
      span.setAttribute(
        'http.request.headers',
        JSON.stringify(redactHeaders(headersToRecord(init?.headers))),
      );
      // info inputs 只携带请求体 — url/method/headers 有专属 attribute
      // info 让 viewer 能把它们渲染成详情行/独立 tab，而不是挤到 body 里
      const requestBody = readRequestBody(init?.body, maxBodyBytes);
      if (requestBody !== undefined)
        span.setAttribute('inputs', stringifyBody(requestBody));
    } catch (error) {
      aiLogger.warn(
        `[httpTraceFetch] 请求 span 设置失败，回退到 untraced fetch: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      span.end();
      return innerFetch(input, init);
    }

    let response: Response;
    try {
      response = await innerFetch(input, init);
    } catch (error) {
      span.recordException(error as Error);
      span.setStatus({
        code: SpanStatusCode.ERROR,
        message: (error as Error)?.message,
      });
      span.end();
      throw error;
    }

    span.setAttribute('http.status', response.status);
    span.setAttribute('http.statusText', response.statusText);
    span.setAttribute(
      'http.response.headers',
      JSON.stringify(redactHeaders(headersToRecord(response.headers))),
    );
    // info response.url 在 redirect 后不一定有值
    // info 但有时会带和请求 url 相同的 ?key=/userinfo 等敏感信息，也需要脱敏
    if (response.url) span.setAttribute('http.response.url', redactUrl(response.url));

    // info 无 body（GET/HEAD/204）→ 无需 tee，立即结束 span
    if (!response.body) {
      span.end();
      return response;
    }

    // info tee 共享 chunk 引用（无字节拷贝）
    // info 分支 a 给 SDK，分支 b 在后台累积用于 span
    // info 捕获路径绝不能破坏真实 AI 流式路径
    // info tee() 和替换 Response 构造器分别保护
    let branches: [ReadableStream<Uint8Array>, ReadableStream<Uint8Array>];
    try {
      branches = response.body.tee();
    } catch (error) {
      // info tee 不可用（如自定义 fetch body）→ 原始 body 不受影响
      aiLogger.warn(
        `[httpTraceFetch] tee 失败，返回原始 response: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      span.setAttribute('http.trace.captureError', String(error));
      span.end();
      return response;
    }

    const [sdkBranch, captureBranch] = branches;
    // info 在启动后台累积之前构建 SDK-facing response
    // info 这样构造失败不会重复 end span（accumulate 链 owns span）
    // info 也不会返回被 tee 锁定的原始 body
    let tracedResponse: Response;
    try {
      tracedResponse = new Response(sdkBranch, {
        status: response.status,
        statusText: response.statusText,
        headers: response.headers,
      });
    } catch (error) {
      aiLogger.warn(
        `[httpTraceFetch] tee 后 Response 构造失败: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      span.setAttribute('http.trace.captureError', String(error));
      span.end();
      void captureBranch.cancel().catch(() => {});
      // info tee 锁定了原始 body，给 SDK 一个最小 Response over `a`
      return new Response(sdkBranch);
    }

    void accumulateBody(captureBranch, maxBodyBytes, init?.signal)
      .then(({ body, error }) => {
        if (body) span.setAttribute('outputs', body);
        if (error) {
          span.recordException(error as Error);
          span.setStatus({
            code: SpanStatusCode.ERROR,
            message: (error as Error)?.message,
          });
        } else if (init?.signal?.aborted) {
          span.setStatus({
            code: SpanStatusCode.ERROR,
            message: 'request aborted before body completed',
          });
        }
        span.end();
      })
      .catch((error) => {
        aiLogger.warn(
          `[httpTraceFetch] body 累积失败: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
        span.recordException(error as Error);
        span.setStatus({
          code: SpanStatusCode.ERROR,
          message: 'body accumulation failed',
        });
        span.end();
      });

    return tracedResponse;
  };
}

/** Drain `stream` up to `maxBytes`, then cancel so tee stops buffering. */
async function accumulateBody(
  stream: ReadableStream<Uint8Array>,
  maxBytes: number,
  signal?: AbortSignal | null,
): Promise<{ body: string; error?: unknown }> {
  const reader = stream.getReader();
  const onAbort = () => void reader.cancel().catch(() => {});
  signal?.addEventListener('abort', onAbort, { once: true });
  const decoder = new TextDecoder();
  let acc = '';
  let streamError: unknown;
  try {
    while (acc.length < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) acc += decoder.decode(value, { stream: true });
    }
  } catch (error) {
    // info 流读取中途出错 — 保留已累积的内容，但 surface 错误
    // info 让 span 标记为 failed，而不是看起来像干净交换
    streamError = error;
  } finally {
    void reader.cancel().catch(() => {});
    signal?.removeEventListener('abort', onAbort);
  }
  return { body: truncate(acc, maxBytes), error: streamError };
}

function readRequestBody(
  body: BodyInit | null | undefined,
  maxBytes: number,
): unknown {
  // info LLM 请求发送 JSON 字符串
  // info 非 string body（streams/FormData/Blob）无法同步读取 → 跳过
  if (typeof body !== 'string') return undefined;
  return body.length <= maxBytes ? parseJsonMaybe(body) : truncate(body, maxBytes);
}

/** Coerce a captured body to the string an OTel attribute requires. */
function stringifyBody(body: unknown): string {
  return typeof body === 'string' ? body : JSON.stringify(body);
}

function parseJsonMaybe(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

function truncate(str: string, max: number): string {
  return str.length > max
    ? `${str.slice(0, max)}…[truncated ${str.length - max} chars]`
    : str;
}

function redactHeaders(
  headers: Record<string, string>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    out[key] = SENSITIVE_HEADER_KEYS.has(key.toLowerCase()) ? '***' : value;
  }
  return out;
}

function headersToRecord(
  headers: HeadersInit | undefined,
): Record<string, string> {
  const out: Record<string, string> = {};
  if (!headers) return out;
  if (headers instanceof Headers) {
    headers.forEach((value, key) => {
      out[key] = value;
    });
  } else if (Array.isArray(headers)) {
    for (const [key, value] of headers) out[key] = value;
  } else {
    for (const [key, value] of Object.entries(headers)) out[key] = String(value);
  }
  return out;
}

function normalizeUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.toString();
  return input.url;
}

function redactUrl(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    let changed = false;
    for (const k of [...u.searchParams.keys()]) {
      if (SENSITIVE_QUERY_KEYS.has(k.toLowerCase())) {
        u.searchParams.set(k, '***');
        changed = true;
      }
    }
    // info Userinfo（user:pass@host）携带与 ?key= 相同的凭证
    // info 剥离它防止 https://user:secret@host/v1 这种代理 URL 进入 trace 文件
    if (u.username || u.password) {
      u.username = '';
      u.password = '';
      changed = true;
    }
    return changed ? u.toString() : rawUrl;
  } catch {
    // info 相对或格式错误 URL（无 host）— 无法安全解析，保持原样
    return rawUrl;
  }
}

function normalizeMethod(
  input: RequestInfo | URL,
  init?: RequestInit,
): string {
  const method =
    init?.method ??
    (input instanceof Request ? input.method : undefined) ??
    'GET';
  return method.toUpperCase();
}
