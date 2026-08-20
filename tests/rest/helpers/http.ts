/**
 * REST 请求封装
 *
 * nodeServer 约定（registerRouter）：
 * - 统一 POST + /api 前缀
 * - 成功直接返回 res.json(handler 返回值)
 * - 错误返回 { code, message }
 */

export interface ApiResult<T> {
  status: number;
  data: T;
  raw: string;
}

/**
 * 发送 POST 请求到 nodeServer
 * @param port 端口
 * @param path 端点路径（未带 /api 前缀时自动补齐）
 * @param body 请求体
 * @param timeoutMs 超时（默认 15s）
 */
export async function postApi<T = unknown>(
  port: number,
  path: string,
  body: unknown = {},
  timeoutMs = 15000,
): Promise<ApiResult<T>> {
  const url = path.startsWith('http')
    ? path
    : `http://127.0.0.1:${port}${path.startsWith('/api') ? path : `/api${path}`}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const raw = await res.text();
  let data: unknown = raw;
  try {
    data = JSON.parse(raw);
  } catch {
    // 非 JSON（如 SSE 首包），保留原始文本
  }
  return { status: res.status, data, raw };
}

/** 判断响应是否为约定的错误结构 { code, message } */
export function isErrorPayload(data: unknown): boolean {
  if (data && typeof data === 'object') {
    const d = data as Record<string, unknown>;
    return typeof d.code === 'string' && typeof d.message === 'string';
  }
  return false;
}

/** 判断响应是否为约定的成功结构（非错误结构即视为成功载荷） */
export function isOkPayload(data: unknown): boolean {
  return !isErrorPayload(data);
}
