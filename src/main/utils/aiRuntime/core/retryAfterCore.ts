/**
 * retryAfterCore — 服务端建议重试时延的三级来源解析（时区无关）。
 *
 * 头部来源（按序探测，取最大值）：
 *  - retry-after-ms（毫秒增量，Anthropic 风格）
 *  - Retry-After（数值秒，或 HTTP 日期）
 *  - x-ratelimit-reset-ms（毫秒增量；大值为纪元 ms/s）
 *  - x-ratelimit-reset（纪元秒）
 *  - x-ratelimit-reset-after（秒）
 *
 * 另解析 body 中的绝对重置戳：无时区墙钟按 catalog 声明的偏移解析
 * （如 Z.AI/Zhipu 北京 UTC+8），偏移可缺省为 UTC；未给偏移时退化为仅相对信号优先。
 */

/** 头部容器（Headers / 普通对象 / 空） */
export type HeadersLike = Headers | Record<string, string | undefined> | undefined | null;

// info 未声明偏移时的默认解析后缀（UTC）
const DEFAULT_NAIVE_RESET_OFFSET = 'Z';

// info catalog 声明的绝对重置戳时区偏移（provider 小写前缀匹配）
const NAIVE_RESET_TIMEZONE_OFFSETS: ReadonlyArray<readonly [string, string]> = [
  ['zhipu', '+08:00'],
  ['z-ai', '+08:00'],
  ['zai', '+08:00'],
  ['glm', '+08:00'],
  ['bigmodel', '+08:00'],
];

// info 英文 "will reset at 2026-09-01 09:44:51"
const WILL_RESET_AT_PATTERN =
  /(?:will\s+)?reset at\s+([0-9]{4}-[0-9]{2}-[0-9]{2}[ T][0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]+)?(?:Z|[+-][0-9]{2}:?[0-9]{2})?)/i;
// info 中文 "将在 2026-09-01 09:44:51 重置"
const CN_RESET_AT_PATTERN = /将在\s*([0-9]{4}-[0-9]{2}-[0-9]{2}\s+[0-9]{2}:[0-9]{2}:[0-9]{2})\s*重置/;
const RESET_AT_PATTERNS: readonly RegExp[] = [WILL_RESET_AT_PATTERN, CN_RESET_AT_PATTERN];

/** 返回 provider 声明的无时区重置戳偏移（无声明返回 undefined，交由默认 UTC 解析） */
export function resolveNaiveResetTimezoneOffset(provider: string | undefined): string | undefined {
  if (!provider) return undefined;
  const normalized = provider.toLowerCase();
  for (const [prefix, offset] of NAIVE_RESET_TIMEZONE_OFFSETS) {
    if (normalized.startsWith(prefix)) return offset;
  }
  return undefined;
}

// info 从 Headers 或普通对象按名取值（忽略大小写）
function getHeaderValue(headers: HeadersLike, name: string): string | undefined {
  if (!headers) return undefined;
  if (headers instanceof Headers) return headers.get(name) ?? undefined;
  const target = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === target && typeof value === 'string') return value;
  }
  return undefined;
}

// info retry-after-ms：纯毫秒增量（>0）
function parseRetryAfterMsHeader(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const ms = Number(value.trim());
  if (!Number.isFinite(ms) || ms <= 0) return undefined;
  return Math.ceil(ms);
}

// info Retry-After：数值秒（×1000）或 HTTP 日期（到点之差）
function parseRetryAfterHeader(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const numeric = Number(trimmed);
  if (Number.isFinite(numeric)) {
    return numeric <= 0 ? undefined : Math.ceil(numeric * 1000);
  }
  const dateMs = Date.parse(trimmed);
  if (!Number.isNaN(dateMs)) {
    const delay = dateMs - Date.now();
    return delay > 0 ? Math.ceil(delay) : undefined;
  }
  return undefined;
}

// info x-ratelimit-reset[-ms]：小值为增量，大值按纪元 ms/s 换算为到点之差
function parseResetHeader(value: string | undefined, unit: 'ms' | 's'): number | undefined {
  if (!value) return undefined;
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) return undefined;
  if (numeric <= 1e9) return Math.ceil(unit === 'ms' ? numeric : numeric * 1000);
  const targetMs = numeric > 1e12 ? numeric : numeric * 1000;
  const delta = targetMs - Date.now();
  return delta > 0 ? Math.ceil(delta) : undefined;
}

// info x-ratelimit-reset-after：纯秒增量（×1000）
function parseResetAfterHeader(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const seconds = Number(value);
  if (!Number.isFinite(seconds) || seconds <= 0) return undefined;
  return Math.ceil(seconds * 1000);
}

/**
 * 读取服务端显式 x-should-retry 裁决：true/false 有效，缺失或未识别返回 undefined。
 * 该头由部分供应商与重试网关下发，存在时压过状态码与文案启发式。
 */
export function getShouldRetryFromHeaders(headers: HeadersLike): boolean | undefined {
  if (!headers) return undefined;
  const value = getHeaderValue(headers, 'x-should-retry');
  if (value === 'true') return true;
  if (value === 'false') return false;
  return undefined;
}

/** 从错误对象（含 cause 链）读取 x-should-retry 裁决 */
export function getShouldRetryFromError(error: unknown): boolean | undefined {
  return getShouldRetryFromHeaders(getHeadersFromError(error));
}

/**
 * 从响应头解析建议重试时延（ms）：五类来源取最大值，均无效返回 undefined。
 */
export function getRetryAfterMsFromHeaders(headers: HeadersLike): number | undefined {
  if (!headers) return undefined;
  const candidates = [
    parseRetryAfterMsHeader(getHeaderValue(headers, 'retry-after-ms')),
    parseRetryAfterHeader(getHeaderValue(headers, 'retry-after')),
    parseResetHeader(getHeaderValue(headers, 'x-ratelimit-reset-ms'), 'ms'),
    parseResetHeader(getHeaderValue(headers, 'x-ratelimit-reset'), 's'),
    parseResetAfterHeader(getHeaderValue(headers, 'x-ratelimit-reset-after')),
  ].filter((value): value is number => value !== undefined);
  return candidates.length === 0 ? undefined : Math.max(...candidates);
}

// info 从错误对象（含 cause 链）提取 headers
export function getHeadersFromError(error: unknown): HeadersLike {
  if (!error || typeof error !== 'object') return undefined;
  const record = error as {
    headers?: unknown;
    response?: { headers?: unknown };
    cause?: unknown;
  };
  const direct = extractHeaders(record.headers) ?? extractHeaders(record.response?.headers);
  if (direct) return direct;
  if (record.cause) return getHeadersFromError(record.cause);
  return undefined;
}

// info 判定值是否为可用头部容器
function extractHeaders(value: unknown): HeadersLike {
  if (!value) return undefined;
  if (value instanceof Headers) return value;
  if (typeof value === 'object') return value as Record<string, string | undefined>;
  return undefined;
}

/** 绝对重置戳解析选项 */
export interface ResetHintOptions {
  // info 无时区墙钟要追加的偏移（如北京 '+08:00'）；缺省按 UTC（'Z'）
  naiveResetTimezoneOffset?: string;
}

/**
 * 从错误 body 解析绝对重置戳（时区无关）：返回相对现在的毫秒数，无法解析返回 undefined。
 * 带偏移的戳直接参与竞争；配置了 provider 偏移的无时区戳同样视为已明确；
 * 既无偏移又未配置时，按 UTC 解析（等价于相对信号缺省兜底）。
 */
export function extractResetStampMs(body: string | undefined, options?: ResetHintOptions): number | undefined {
  if (!body) return undefined;
  let longest: number | undefined;
  for (const pattern of RESET_AT_PATTERNS) {
    const match = pattern.exec(body);
    if (!match?.[1]) continue;
    const normalized = match[1].replace(' ', 'T');
    const hasOffset = /(?:Z|[+-][0-9]{2}:?[0-9]{2})$/i.test(normalized);
    const configuredOffset = options?.naiveResetTimezoneOffset;
    const suffix = hasOffset ? '' : (configuredOffset ?? DEFAULT_NAIVE_RESET_OFFSET);
    const parsed = Date.parse(`${normalized}${suffix}`);
    if (Number.isNaN(parsed) || parsed <= Date.now()) continue;
    const delta = parsed - Date.now();
    if (longest === undefined || delta > longest) longest = delta;
  }
  return longest;
}
