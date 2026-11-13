/**
 * 鉴权轮转请求快照与 Key 改写核心（纯请求处理，不触及账户健康）
 *
 * 口径：
 * - 轮转前一次性缓冲请求体，保证多次尝试发送相同内容；
 * - Key 可位于请求头或 URL 查询参数，统一识别与改写；
 * - 请求体超过上限时不缓冲，交由调用方原样透传。
 */

/** 请求体缓冲上限（超过则不轮转，避免大请求重复占用内存） */
export const AUTH_ROTATION_MAX_BODY_BYTES = 8 * 1024 * 1024;

/** 请求快照（轮转期间复用同一 body） */
export interface RotationRequest {
  /** 方法 */
  method: string;
  /** 当前 URL */
  url: string;
  /** 当前请求头 */
  headers: Headers;
  /** 已经渲染好的请求体 */
  body?: ArrayBuffer;
  /** 中止信号 */
  signal: AbortSignal | null;
}

/** 从请求头或 URL 中提取当前使用的 Key */
export function extractRequestKey(
  url: string,
  headers: Headers,
  keys: readonly string[],
): string | undefined {
  const candidates = new Set(keys);
  for (const [, value] of headers.entries()) {
    for (const key of candidates) {
      if (value === key || value.includes(key)) {
        return key;
      }
    }
  }
  const urlKey = new URL(url).searchParams.get('key');
  if (urlKey && candidates.has(urlKey)) {
    return urlKey;
  }
  return undefined;
}

/** 把 Key 从请求头与 URL 中替换掉 */
export function rewriteRequestKey(
  url: string,
  headers: Headers,
  from: string,
  to: string,
): { url: string; headers: Headers } {
  const nextHeaders = new Headers(headers);
  for (const [name, value] of nextHeaders.entries()) {
    if (value === from) {
      nextHeaders.set(name, to);
      continue;
    }
    if (value.includes(from)) {
      nextHeaders.set(name, value.split(from).join(to));
    }
  }
  let nextUrl = url;
  try {
    const parsed = new URL(url);
    if (parsed.searchParams.get('key') === from) {
      parsed.searchParams.set('key', to);
      nextUrl = parsed.toString();
    }
  } catch {
    // info 非标准 URL：只改写请求头
  }
  return { url: nextUrl, headers: nextHeaders };
}

/** 构造实际发送的 Request */
export function buildRequest(request: RotationRequest): Request {
  return new Request(request.url, {
    method: request.method,
    headers: request.headers,
    ...(request.body ? { body: request.body.slice(0) } : {}),
    ...(request.signal ? { signal: request.signal } : {}),
  });
}

/** 归一化输入与初始化参数 */
export async function normalizeRequest(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<RotationRequest | null> {
  const source =
    typeof input === 'string' || input instanceof URL
      ? new Request(input, init)
      : input;
  const method = (init?.method ?? source.method ?? 'GET').toUpperCase();
  const bodyless = method === 'GET' || method === 'HEAD';
  let body: ArrayBuffer | undefined;
  if (!bodyless) {
    const length = Number(source.headers.get('content-length') ?? '0');
    if (length > AUTH_ROTATION_MAX_BODY_BYTES) {
      return null;
    }
    body = await source.clone().arrayBuffer();
    if (body.byteLength > AUTH_ROTATION_MAX_BODY_BYTES) {
      return null;
    }
  }
  return {
    method,
    url: source.url,
    headers: new Headers(source.headers),
    ...(body ? { body } : {}),
    signal: init?.signal ?? source.signal ?? null,
  };
}
