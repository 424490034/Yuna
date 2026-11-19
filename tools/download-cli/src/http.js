import { DEFAULT_TIMEOUT_MS, USER_AGENT } from './constants.js';
import { connectionError, serverError } from './errors.js';

// IPv6 主机在 URL 中需要方括号
export function formatHostForUrl(host) {
  const value = String(host).trim();
  return value.includes(':') && !value.startsWith('[') ? `[${value}]` : value;
}

// 构建 nodeServer 基础地址
export function buildBaseUrl({ host, port, protocol = 'http' }) {
  return `${protocol}://${formatHostForUrl(host)}:${port}/api`;
}

// 将 fetch 网络异常映射为可读的 CliError
export function mapNetworkError(error, timeoutMs, endpoint) {
  const message = error instanceof Error ? error.message : String(error);
  const causeCode = error?.cause?.code;
  const suffix = endpoint ? `（${endpoint}）` : '';

  if (
    error?.name === 'TimeoutError' ||
    error?.name === 'AbortError' ||
    causeCode === 'UND_ERR_CONNECT_TIMEOUT' ||
    /timeout|timed out/i.test(message)
  ) {
    return connectionError(`请求下载中心超时（${timeoutMs}ms）${suffix}`, {
      code: 'TIMEOUT',
      cause: error,
    });
  }

  if (
    causeCode === 'ECONNREFUSED' ||
    causeCode === 'ECONNRESET' ||
    /ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN|fetch failed/i.test(message)
  ) {
    return connectionError(`无法连接下载中心${suffix}：${message}`, {
      code: 'CONNECTION_FAILED',
      cause: error,
    });
  }

  return connectionError(`网络请求失败${suffix}：${message}`, {
    code: 'NETWORK_ERROR',
    cause: error,
  });
}

// 创建轻量 HTTP 客户端
export function createClient({
  host,
  port,
  protocol = 'http',
  token,
  timeout = DEFAULT_TIMEOUT_MS,
  fetchImpl = fetch,
}) {
  const baseUrl = buildBaseUrl({ host, port, protocol });

  // 发送 POST 请求并解析 JSON 响应
  async function request(pathname, { method = 'POST', body, timeoutMs = timeout } = {}) {
    const url = `${baseUrl}${pathname.startsWith('/') ? pathname : `/${pathname}`}`;
    const headers = {
      accept: 'application/json',
      'user-agent': USER_AGENT,
    };
    if (body !== undefined) {
      headers['content-type'] = 'application/json';
    }
    // token 只放在请求头，不进入 URL 与日志
    if (token) {
      headers.token = token;
      headers['x-yuna-token'] = token;
      headers.authorization = `Bearer ${token}`;
    }

    let response;
    try {
      response = await fetchImpl(url, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      throw mapNetworkError(error, timeoutMs, url);
    }

    let text;
    try {
      text = await response.text();
    } catch (error) {
      throw mapNetworkError(error, timeoutMs, url);
    }

    let payload;
    if (text) {
      try {
        payload = JSON.parse(text);
      } catch {
        payload = undefined;
      }
    }

    if (!response.ok) {
      // 兼容顶层错误字段与 Headless 的 error 包裹结构
      const nested =
        payload && typeof payload === 'object' && payload.error
          ? payload.error
          : undefined;
      const message =
        (nested && typeof nested.message === 'string' && nested.message) ||
        (payload &&
          typeof payload === 'object' &&
          typeof payload.message === 'string' &&
          payload.message) ||
        text.trim() ||
        response.statusText ||
        `HTTP ${response.status}`;
      const code =
        (nested && typeof nested.code === 'string' && nested.code) ||
        (payload &&
          typeof payload === 'object' &&
          typeof payload.code === 'string' &&
          payload.code) ||
        `HTTP_${response.status}`;
      throw serverError(`下载中心返回错误（${response.status}）：${message}`, {
        code,
        status: response.status,
      });
    }

    if (!text) {
      return null;
    }
    if (payload === undefined) {
      throw serverError('下载中心返回了非 JSON 响应', {
        code: 'INVALID_RESPONSE',
        status: response.status,
      });
    }
    return payload;
  }

  return {
    baseUrl,
    request,
    get: (pathname, options = {}) =>
      request(pathname, { ...options, method: 'GET' }),
    post: (pathname, body, options = {}) =>
      request(pathname, { ...options, method: 'POST', body }),
  };
}
