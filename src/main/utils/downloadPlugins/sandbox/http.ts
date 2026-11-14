import type {
  DownloadPluginHttpRequest,
  DownloadPluginHttpResponse,
} from '../types';

/** 最大响应字节数 */
const MAX_RESPONSE_BYTES = 1024 * 1024;

/** 默认请求超时 */
const DEFAULT_TIMEOUT_MS = 10_000;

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

/**
 * 执行受控 HTTP 请求
 * @param request 请求参数
 * @returns HTTP 响应
 */
export const performSandboxHttp = async (
  request: DownloadPluginHttpRequest,
): Promise<DownloadPluginHttpResponse> => {
  const controller = new AbortController();
  const timeoutMs = request.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(request.url, {
      method: request.method ?? 'GET',
      headers: request.headers,
      body: request.body,
      redirect: 'follow',
      signal: controller.signal,
    });
    const { body, truncated } = await readLimitedBody(response);
    const headers: Record<string, string> = {};
    response.headers.forEach((value, name) => {
      headers[name] = value;
    });
    return { status: response.status, headers, body, truncated };
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error('HTTP 请求超时');
    }
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`HTTP 请求失败：${message}`);
  } finally {
    clearTimeout(timer);
  }
};
