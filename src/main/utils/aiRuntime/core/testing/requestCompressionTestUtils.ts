/**
 * 请求压缩测试共享工具（fetch 替身与请求构造）。
 */

import type { ModelCapabilities } from '../types';

/** fetch 替身的调用记录 */
export interface CapturedCall {
  body: RequestInit['body'];
  headers: Record<string, string>;
}

/** 记录调用的 fetch 替身形态 */
export type CaptureFetch = (
  url: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

/** 归一化请求头为普通对象（大小写按原样保留） */
function normalizeHeaders(input: RequestInit['headers']): Record<string, string> {
  if (!input) return {};
  if (input instanceof Headers) {
    return Object.fromEntries(input.entries());
  }
  if (Array.isArray(input)) {
    return Object.fromEntries(input);
  }
  return { ...input };
}

/** 构造记录调用的 fetch 替身（按序返回响应，耗尽后返回 200） */
export function captureFetch(responses: Response[]): {
  calls: CapturedCall[];
  fetch: CaptureFetch;
} {
  const calls: CapturedCall[] = [];
  const fetch: CaptureFetch = async (_url, init) => {
    calls.push({
      body: init?.body,
      headers: normalizeHeaders(init?.headers),
    });
    const next = responses.shift();
    return next ?? new Response('{}', { status: 200 });
  };
  return { calls, fetch };
}

/** 构造能力位（仅关注压缩/prewarm 声明，其余取安全缺省） */
export function caps(over: Partial<ModelCapabilities> = {}): ModelCapabilities {
  return {
    contextWindow: 200_000,
    supportsTools: true,
    supportsReasoning: false,
    supportsVision: false,
    ...over,
  };
}

/** 构造 POST 请求 init */
export function post(
  body: string,
  headers: Record<string, string> = {},
): RequestInit {
  return {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body,
  };
}

/** 构造非 JSON 代理拒绝响应 */
export function proxyRejection(status: number): Response {
  return new Response('<html><body>blocked by policy</body></html>', {
    status,
    headers: { 'Content-Type': 'text/html' },
  });
}

/** 构造官方编码拒绝 JSON 响应 */
export function encodingRejection(): Response {
  return new Response(
    JSON.stringify({
      type: 'error',
      error: {
        type: 'invalid_request_error',
        message: 'request body is not valid JSON',
      },
    }),
    { status: 400 },
  );
}
