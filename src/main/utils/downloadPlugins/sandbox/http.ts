import { deadline, timeoutOf } from '@deepseek-ai/dsh-timeout';

import { assertUrlAllowedByHostPermissions } from '../external/hostPermissions';
import type {
  DownloadPluginHttpRequest,
  DownloadPluginHttpResponse,
} from '../types';
import { assertPublicHttpUrl } from './httpGuard';

/** 最大响应字节数 */
const MAX_RESPONSE_BYTES = 1024 * 1024;

/** 默认请求超时 */
const DEFAULT_TIMEOUT_MS = 10_000;

/** 最大重定向次数 */
const MAX_REDIRECTS = 5;

/** 需要处理的重定向状态码 */
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

/**
 * 读取受限响应体
 * @param response 响应对象
 * @returns 响应文本与截断标记
 */
const readLimitedBody = async (
  response: Response,
): Promise<{ body: string; truncated: boolean }> => {
  if (!response.body) {
    return { body: '', truncated: false };
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  let truncated = false;
  let finished = false;
  while (!finished) {
    const { done, value } = await reader.read();
    finished = done;
    if (finished) {
      break;
    }
    if (!value) {
      continue;
    }
    total += value.length;
    if (total > MAX_RESPONSE_BYTES) {
      const allowed = value.length - (total - MAX_RESPONSE_BYTES);
      chunks.push(value.subarray(0, Math.max(0, allowed)));
      truncated = true;
      await reader.cancel();
      break;
    }
    chunks.push(value);
  }
  const merged = new Uint8Array(
    chunks.reduce((size, chunk) => size + chunk.length, 0),
  );
  let offset = 0;
  chunks.forEach((chunk) => {
    merged.set(chunk, offset);
    offset += chunk.length;
  });
  return {
    body: new TextDecoder().decode(merged),
    truncated,
  };
};

/** HTTP 网络作用域策略 */
export interface SandboxHttpScope {
  /** 清单声明的网络作用域 */
  hostPermissions: ReadonlyArray<string>;
  /** 是否强制执行作用域校验 */
  enforce: boolean;
}

/**
 * 执行受控 HTTP 请求
 * @param request 请求参数
 * @param scope 网络作用域策略
 * @returns HTTP 响应
 */
export const performSandboxHttp = async (
  request: DownloadPluginHttpRequest,
  scope?: SandboxHttpScope,
): Promise<DownloadPluginHttpResponse> => {
  const timeoutMs = request.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const requestDeadline = deadline(undefined, timeoutMs, 'PLUGIN_HTTP_TIMEOUT');
  try {
    let currentUrl = new URL(request.url);
    let method = request.method ?? 'GET';
    let body = request.body;
    let requestHeaders: Record<string, string> = { ...(request.headers ?? {}) };

    for (let redirectCount = 0; ; redirectCount += 1) {
      await assertPublicHttpUrl(currentUrl.href);
      if (scope?.enforce) {
        assertUrlAllowedByHostPermissions(
          scope.hostPermissions,
          currentUrl,
        );
      }
      const response = await fetch(currentUrl, {
        method,
        headers: requestHeaders,
        body,
        redirect: 'manual',
        signal: requestDeadline.signal,
      });
      const location = response.headers.get('location');
      if (!REDIRECT_STATUSES.has(response.status) || !location) {
        const { body: responseBody, truncated } = await readLimitedBody(response);
        const headers: Record<string, string> = {};
        response.headers.forEach((value, name) => {
          headers[name] = value;
        });
        return {
          status: response.status,
          headers,
          body: responseBody,
          truncated,
        };
      }

      if (redirectCount >= MAX_REDIRECTS) {
        await response.body?.cancel();
        throw new Error('HTTP 重定向次数超过限制');
      }

      const nextUrl = new URL(location, currentUrl);
      await response.body?.cancel();
      if (
        response.status === 303 ||
        ((response.status === 301 || response.status === 302) &&
          method === 'POST')
      ) {
        method = 'GET';
        body = undefined;
        requestHeaders = Object.fromEntries(
          Object.entries(requestHeaders).filter(
            ([name]) => name.toLowerCase() !== 'content-length',
          ),
        );
      }
      currentUrl = nextUrl;
    }
  } catch (error) {
    if (timeoutOf(requestDeadline.signal, 'PLUGIN_HTTP_TIMEOUT') || (error instanceof Error && error.name === 'AbortError')) {
      throw new Error('HTTP 请求超时');
    }
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`HTTP 请求失败：${message}`);
  } finally {
    requestDeadline[Symbol.dispose]();
  }
};
