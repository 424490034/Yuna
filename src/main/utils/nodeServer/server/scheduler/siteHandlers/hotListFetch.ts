import { deadline } from '@deepseek-ai/dsh-timeout';

/**
 * hotListFetch — 热榜拉取公共工具
 *
 * 统一超时、JSON 解析、字段宽松读取与 HTML 去标签；fetch 可注入便于单测。
 */

/** 单次请求默认超时 */
export const HOT_LIST_TIMEOUT_MS = 8000;

/** 单站默认条数 */
export const HOT_LIST_DEFAULT_LIMIT = 10;

/** 单站条数上限 */
export const HOT_LIST_MAX_LIMIT = 20;

/** 通用请求头（避免默认 UA 被拒） */
export const HOT_LIST_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';

/** fetch 注入类型 */
export type FetchLike = (
  input: string,
  init?: RequestInit,
) => Promise<Response>;

/** 宽松读取普通对象 */
export function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

/** 宽松读取数组 */
export function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** 读取非空字符串 */
export function readStr(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** 读取有限数字 */
export function readNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

/** 去除 HTML 标签与多余空白 */
export function stripHtmlTags(value: string): string {
  return value
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** 条数收敛到允许区间 */
export function clampLimit(value: unknown): number {
  const parsed = typeof value === 'number' && Number.isFinite(value) ? value : HOT_LIST_DEFAULT_LIMIT;
  return Math.min(Math.max(Math.floor(parsed), 1), HOT_LIST_MAX_LIMIT);
}

/** 提取错误文案 */
export function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return String(error ?? '未知错误');
}

/** 带超时拉取 JSON（非 2xx 抛错） */
export async function fetchJsonWithTimeout(
  url: string,
  init: RequestInit,
  options: { timeoutMs?: number; fetchImpl?: FetchLike } = {},
): Promise<unknown> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? HOT_LIST_TIMEOUT_MS;
  const requestDeadline = deadline(init.signal ?? undefined, timeoutMs, 'HOT_LIST_FETCH_TIMEOUT');
  try {
    const response = await fetchImpl(url, { ...init, signal: requestDeadline.signal });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    return (await response.json()) as unknown;
  } finally {
    requestDeadline[Symbol.dispose]();
  }
}
