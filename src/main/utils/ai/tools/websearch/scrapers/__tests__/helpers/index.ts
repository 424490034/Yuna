// info 抓取器测试公共工具:静态 fetch 注入与 fixture 响应构造

import type { FetchImpl, ScrapeHttpResponse } from '../../types';

// info 构造静态 JSON 响应
export function jsonResponse(body: string, status = 200): ScrapeHttpResponse {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name: string) => (name.toLowerCase() === 'content-type' ? 'application/json' : null) },
    text: async () => body,
  };
}

// info 构造静态 HTML 响应
export function htmlResponse(body: string, status = 200): ScrapeHttpResponse {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name: string) => (name.toLowerCase() === 'content-type' ? 'text/html' : null) },
    text: async () => body,
  };
}

// info 构造按 URL 路由的静态 fetch 实现(fixture 表命中即返回,未命中抛错)
export function createRoutedFetch(
  routes: Record<string, ScrapeHttpResponse>,
): FetchImpl {
  return async (url: string) => {
    // info 精确匹配优先
    const direct = routes[url];
    if (direct) return direct;
    // info 前缀匹配兜底(便于 URL 带查询参数场景)
    const prefixKey = Object.keys(routes).find((key) => url.startsWith(key));
    if (prefixKey) return routes[prefixKey];
    throw new Error(`测试 fixture 未覆盖 URL: ${url}`);
  };
}

// info 构造错误响应(非 2xx)
export function errorResponse(status: number): ScrapeHttpResponse {
  return {
    ok: false,
    status,
    headers: { get: () => null },
    text: async () => `HTTP ${status}`,
  };
}
