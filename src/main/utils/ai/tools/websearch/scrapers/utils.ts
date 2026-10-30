// info 精选站点抓取器公共能力:fetch 封装、JSON 解析、HTML 抽取工具

import { htmlToMarkdown, htmlToText } from '../../../../aiRuntime/mcp/builtins/fetch/htmlToText';
import type {
  FetchImpl,
  ScrapeHttpResponse,
  ScrapeOptions,
} from './types';

// info 桌面浏览器 UA(降低被站点风控拦截概率)
export const SCRAPE_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

// info 默认硬超时(毫秒)
export const DEFAULT_TIMEOUT_MS = 15_000;

// info 单次响应体大小上限(2MB)
export const MAX_BODY_BYTES = 2 * 1024 * 1024;

// info 默认 fetch 实现(全局 fetch,超时/上限/UA 统一收敛在此)
export const defaultFetchImpl: FetchImpl = async (url, init) => {
  // info 合并 UA 与调用方附加头
  const headers = { 'User-Agent': SCRAPE_USER_AGENT, ...init.headers };

  // info 超时控制器(与外部 signal 任一触发即中止)
  const timeoutController = new AbortController();
  // info 超时定时器句柄
  const timer: NodeJS.Timeout | undefined = setTimeout(
    () => timeoutController.abort(),
    DEFAULT_TIMEOUT_MS,
  );
  // info 外部中止时的联动函数
  const onExternalAbort = () => timeoutController.abort();

  if (init.signal) {
    if (init.signal.aborted) timeoutController.abort();
    else init.signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  try {
    const response = await fetch(url, {
      method: 'GET',
      headers,
      signal: timeoutController.signal,
      redirect: 'follow',
    });

    // info content-length 预检(超限直接拒绝,不读流)
    const declaredLength = Number.parseInt(
      response.headers.get('content-length') ?? '',
      10,
    );
    if (!Number.isNaN(declaredLength) && declaredLength > MAX_BODY_BYTES) {
      throw new Error(`响应体超过上限: ${declaredLength} > ${MAX_BODY_BYTES}`);
    }

    // info 读取文本并校验实际上限
    const text = await response.text();
    if (Buffer.byteLength(text, 'utf-8') > MAX_BODY_BYTES) {
      throw new Error(`响应体超过上限: ${MAX_BODY_BYTES}`);
    }

    // info 归一为最小响应结构
    const normalized: ScrapeHttpResponse = {
      ok: response.ok,
      status: response.status,
      headers: { get: (name) => response.headers.get(name) },
      text: async () => text,
    };
    return normalized;
  } finally {
    // info 清理定时器与外部监听
    if (timer) clearTimeout(timer);
    if (init.signal) init.signal.removeEventListener('abort', onExternalAbort);
  }
};

// info 解析调用方 opts 得到实际可用的 fetch 实现与合并请求头
export function resolveFetch(opts?: ScrapeOptions): {
  fetchImpl: FetchImpl;
  headers: Record<string, string>;
} {
  // info 注入实现优先,否则走默认实现
  const fetchImpl = opts?.fetchImpl ?? defaultFetchImpl;
  const headers = { Accept: '*/*', ...(opts?.headers ?? {}) };
  return { fetchImpl, headers };
}

// info 抓取文本(非 2xx 抛错,带超时与上限保护)
export async function fetchText(
  url: string,
  opts?: ScrapeOptions,
): Promise<string> {
  const { fetchImpl, headers } = resolveFetch(opts);
  const response = await fetchImpl(url, {
    signal: opts?.signal,
    headers,
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}: ${url}`);
  }
  return response.text();
}

// info 抓取并解析 JSON(解析失败抛错)
export async function fetchJson<T>(url: string, opts?: ScrapeOptions): Promise<T> {
  const text = await fetchText(url, {
    ...opts,
    headers: { Accept: 'application/json', ...(opts?.headers ?? {}) },
  });
  return JSON.parse(text) as T;
}

// info 安全解析 JSON(失败返回 null,供降级路径)
export function tryParseJson<T>(text: string): T | null {
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

// info 从 unknown 记录中安全取字符串字段
export function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

// info 从 unknown 记录中安全取数值字段
export function asNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

// info HTML 转纯文本(复用内置 fetch 的抽取能力)
export function toText(html: string): string {
  return htmlToText(html);
}

// info HTML 转 Markdown(复用内置 fetch 的正文抽取能力)
export function toMarkdown(html: string): string {
  return htmlToMarkdown(html);
}

// info 解码 HTML 实体与常见标签为可读文本(适用于 JSON 内嵌 HTML 片段)
export function decodeHtmlSnippet(html: string): string {
  return html
    .replace(/<p>/g, '\n\n')
    .replace(/<\/p>/g, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .trim();
}

// info Markdown 加粗字段行(值为空时返回空串)
export function boldField(label: string, value: string): string {
  return value ? `**${label}:** ${value}\n` : '';
}

// info 折叠多余空行并去首尾空白
export function finalizeContent(content: string): string {
  return content.replace(/\n{3,}/g, '\n\n').trim();
}
