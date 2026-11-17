/**
 * 通用 HTTP 抓取工具（websearch 引擎内部）
 * 硬超时 + 响应体字节上限 + 声明字符集解码 + 浏览器 UA 伪装
 */
import { decodeResponseBody } from '../../openclaw/utils/webCharsetCore';

// 默认硬超时（毫秒）
export const DEFAULT_TIMEOUT_MS = 15_000;

// 响应体字节上限（2MB，超出即截断读取）
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;

// 浏览器 UA（免费链 HTML 源必需，防最简爬虫拦截）
export const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

// 合并调用方取消信号与硬超时信号
export function withHardTimeout(signal: AbortSignal | undefined, timeoutMs: number): AbortSignal {
  const timeout = AbortSignal.timeout(timeoutMs);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

// 流式读取响应体字节（达到上限即截断并取消连接），再按声明字符集解码
async function readBodyWithLimit(response: Response, maxBytes: number): Promise<string> {
  const contentType = response.headers.get('content-type');
  const reader = response.body?.getReader();
  if (!reader) {
    const bytes = new Uint8Array(await response.arrayBuffer());
    const capped = bytes.byteLength > maxBytes ? bytes.subarray(0, maxBytes) : bytes;
    return decodeResponseBody(capped, contentType);
  }
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    if (!value || value.byteLength === 0) {
      continue;
    }
    // 超出上限时保留头部字节并停止读取，避免内存膨胀
    if (received + value.byteLength > maxBytes) {
      const remaining = Math.max(0, maxBytes - received);
      if (remaining > 0) {
        chunks.push(value.subarray(0, remaining));
      }
      void reader.cancel().catch(() => undefined);
      break;
    }
    received += value.byteLength;
    chunks.push(value);
    if (received >= maxBytes) {
      void reader.cancel().catch(() => undefined);
      break;
    }
  }
  // GBK/Shift_JIS 等非 UTF-8 页面按头部声明或 meta 嗅探解码
  return decodeResponseBody(Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))), contentType);
}

// 通用 JSON POST 请求（含鉴权头/超时/响应上限，返回解析后的 JSON）
export async function postJson(
  url: string,
  body: Record<string, unknown>,
  options: {
    // 请求头（鉴权等）
    headers?: Record<string, string>;
    // 取消信号
    signal?: AbortSignal;
    // 硬超时（毫秒）
    timeoutMs: number;
  },
): Promise<unknown> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...(options.headers ?? {}) },
    body: JSON.stringify(body),
    signal: withHardTimeout(options.signal, options.timeoutMs),
  });
  const text = await readBodyWithLimit(response, MAX_RESPONSE_BYTES);
  if (!response.ok) {
    return { __httpStatus: response.status, __httpBody: text };
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return { __httpStatus: 500, __httpBody: 'invalid JSON response' };
  }
}

// 通用 GET 请求（返回文本；非 2xx 抛出状态错误，供 HTML 源解析用）
export async function getText(
  url: string,
  options: {
    // 请求头
    headers?: Record<string, string>;
    // 取消信号
    signal?: AbortSignal;
    // 硬超时（毫秒）
    timeoutMs: number;
  },
): Promise<string> {
  const response = await fetch(url, {
    headers: { 'User-Agent': BROWSER_UA, Accept: 'text/html,*/*;q=0.8', ...(options.headers ?? {}) },
    signal: withHardTimeout(options.signal, options.timeoutMs),
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} ${response.statusText}`);
  }
  return readBodyWithLimit(response, MAX_RESPONSE_BYTES);
}

// 判断返回值是否为 HTTP 错误标记对象（postJson 非成功态返回）
export function isHttpFailure(value: unknown): { status: number; body: string } | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const record = value as { __httpStatus?: unknown; __httpBody?: unknown };
  if (typeof record.__httpStatus === 'number' && record.__httpStatus > 0) {
    return { status: record.__httpStatus, body: typeof record.__httpBody === 'string' ? record.__httpBody : '' };
  }
  return undefined;
}

// HTML 文本解码：去标签 + 常见实体反转义 + 空白折叠
export function decodeHtmlText(value: string): string {
  return value
    .replace(/<[^>]*>/g, ' ')
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCharCode(Number.parseInt(code, 16)))
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}
