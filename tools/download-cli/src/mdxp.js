import { DEFAULT_TIMEOUT_MS, USER_AGENT } from './constants.js';
import { connectionError, serverError } from './errors.js';
import { formatHostForUrl, mapNetworkError } from './http.js';

// 构建 MDXP 基础地址
export function buildMdxpUrl({ host, port, protocol = 'http', pathname = '' }) {
  return `${protocol}://${formatHostForUrl(host)}:${port}${pathname}`;
}

// 创建 MDXP JSON-RPC 客户端
export function createMdxpClient({
  host,
  port,
  protocol = 'http',
  token,
  timeout = DEFAULT_TIMEOUT_MS,
  fetchImpl = fetch,
}) {
  const endpoint = buildMdxpUrl({ host, port, protocol, pathname: '/mdxp' });
  let nextId = 1;

  // 发送 JSON-RPC 调用
  async function call(method, params = {}, options = {}) {
    const headers = {
      accept: 'application/json',
      'content-type': 'application/json',
      'user-agent': USER_AGENT,
    };
    if (token) {
      headers.authorization = `Bearer ${token}`;
    }
    let response;
    try {
      response = await fetchImpl(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: nextId++,
          method,
          params,
        }),
        signal: AbortSignal.timeout(options.timeoutMs ?? timeout),
      });
    } catch (error) {
      throw mapNetworkError(error, options.timeoutMs ?? timeout, endpoint);
    }

    let payload;
    try {
      payload = await response.json();
    } catch (error) {
      throw mapNetworkError(error, options.timeoutMs ?? timeout, endpoint);
    }
    if (!response.ok || (payload && payload.error)) {
      const error = payload?.error ?? {};
      throw serverError(
        `MDXP 调用失败（${response.status}）：${error.message ?? response.statusText}`,
        {
          code: error.data?.appCode ?? error.code ?? `HTTP_${response.status}`,
          status: response.status,
        },
      );
    }
    return payload?.result ?? null;
  }

  return { endpoint, call };
}

// 申请设备码
export async function requestPairing({
  host,
  port,
  protocol = 'http',
  clientName,
  timeout = DEFAULT_TIMEOUT_MS,
  fetchImpl = fetch,
}) {
  const endpoint = buildMdxpUrl({ host, port, protocol, pathname: '/mdxp/pair/request' });
  let response;
  try {
    response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'user-agent': USER_AGENT },
      body: JSON.stringify({ clientName }),
      signal: AbortSignal.timeout(timeout),
    });
  } catch (error) {
    throw mapNetworkError(error, timeout, endpoint);
  }
  if (!response.ok) {
    throw connectionError(`申请配对失败（${response.status}）`, {
      code: `HTTP_${response.status}`,
    });
  }
  return response.json();
}

// 轮询设备码
export async function pollPairing({
  host,
  port,
  protocol = 'http',
  requestId,
  timeout = DEFAULT_TIMEOUT_MS,
  fetchImpl = fetch,
}) {
  const endpoint = buildMdxpUrl({ host, port, protocol, pathname: '/mdxp/pair/poll' });
  let response;
  try {
    response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'user-agent': USER_AGENT },
      body: JSON.stringify({ requestId }),
      signal: AbortSignal.timeout(timeout),
    });
  } catch (error) {
    throw mapNetworkError(error, timeout, endpoint);
  }
  if (!response.ok) {
    throw connectionError(`轮询配对失败（${response.status}）`, {
      code: `HTTP_${response.status}`,
    });
  }
  return response.json();
}
