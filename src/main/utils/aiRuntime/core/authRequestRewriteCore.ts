/**
 * 鉴权轮转请求快照与 Key 改写核心（纯请求处理，不触及账户健康）
 *
 * 口径：
 * - 轮转前一次性缓冲请求体，保证多次尝试发送相同内容；
 * - Key 可位于请求头或 URL 查询参数，统一识别与改写；
 * - 请求体超过上限时不缓冲，交由调用方原样透传。
 */

/** 请求体缓冲上限（超过则不轮转，避免大请求重复占用内存） */
export const AUTH_ROTATION_MAX_BODY_BYTES = 8 * 1024 * 1024;

/** 请求快照（轮转期间复用同一 body） */
export interface RotationRequest {
  /** 方法 */
  method: string;
  /** 当前 URL */
  url: string;
  /** 当前请求头 */
  headers: Headers;
  /** 已经渲染好的请求体 */
  body?: ArrayBuffer;
  /** 中止信号 */
  signal: AbortSignal | null;
}

/** 精确优先的凭据头（整值交换） */
const EXACT_KEY_HEADERS = ['authorization', 'x-api-key'] as const;

/** 允许回退匹配的凭据头（其余头部一律不识别、不改写） */
const FALLBACK_KEY_HEADERS = new Set([
  'authorization',
  'proxy-authorization',
  'x-api-key',
  'api-key',
  'x-goog-api-key',
  'x-auth-token',
  'api-token',
]);

/** Key 词边界字符集 */
const KEY_TOKEN_CHAR = /[A-Za-z0-9_-]/;

/** 判断字符是否属于 Key 标识符 */
function isKeyTokenChar(value: string | undefined): boolean {
  return value !== undefined && KEY_TOKEN_CHAR.test(value);
}

/** 判断 Key 在指定位置是否处于词边界 */
function isBoundedOccurrence(value: string, key: string, index: number): boolean {
  if (index < 0) {
    return false;
  }
  const before = index > 0 ? value[index - 1] : undefined;
  const after = value[index + key.length];
  return !isKeyTokenChar(before) && !isKeyTokenChar(after);
}

/** 按最长优先查找处于词边界的 Key */
function findBoundedKey(value: string, keys: readonly string[]): string | undefined {
  const ordered = [...keys].sort((left, right) => right.length - left.length);
  for (const key of ordered) {
    if (!key) {
      continue;
    }
    let index = value.indexOf(key);
    while (index >= 0) {
      if (isBoundedOccurrence(value, key, index)) {
        return key;
      }
      index = value.indexOf(key, index + key.length);
    }
  }
  return undefined;
}

/** 精确头整值识别（支持 Bearer 前缀） */
function matchExactHeaderKey(value: string, keys: readonly string[]): string | undefined {
  const candidates = new Set(keys);
  if (candidates.has(value)) {
    return value;
  }
  const bearer = /^Bearer\s+(\S+)\s*$/i.exec(value);
  if (bearer && candidates.has(bearer[1])) {
    return bearer[1];
  }
  return undefined;
}

/** 精确头整值改写（保留 Bearer 前缀与尾随空白） */
function rewriteExactHeaderValue(
  value: string,
  from: string,
  to: string,
): string | undefined {
  if (value === from) {
    return to;
  }
  const bearer = /^(Bearer\s+)(\S+)(\s*)$/i.exec(value);
  if (bearer && bearer[2] === from) {
    return `${bearer[1]}${to}${bearer[3]}`;
  }
  return undefined;
}

/** 按词边界替换 Key（不触碰边界外的子串） */
function replaceBoundedKey(value: string, from: string, to: string): string {
  let result = '';
  let cursor = 0;
  let index = value.indexOf(from);
  while (index >= 0) {
    if (isBoundedOccurrence(value, from, index)) {
      result += value.slice(cursor, index) + to;
      cursor = index + from.length;
    }
    index = value.indexOf(from, index + from.length);
  }
  return cursor === 0 ? value : result + value.slice(cursor);
}

/** 从请求头或 URL 中提取当前使用的 Key */
export function extractRequestKey(
  url: string,
  headers: Headers,
  keys: readonly string[],
): string | undefined {
  for (const name of EXACT_KEY_HEADERS) {
    const value = headers.get(name);
    if (!value) {
      continue;
    }
    const matched = matchExactHeaderKey(value, keys);
    if (matched) {
      return matched;
    }
  }
  // info 回退匹配跨凭据头取最长命中，避免短 Key 抢先覆盖长 Key
  let fallbackKey: string | undefined;
  for (const [name, value] of headers.entries()) {
    if (!FALLBACK_KEY_HEADERS.has(name.toLowerCase())) {
      continue;
    }
    const matched = findBoundedKey(value, keys);
    if (matched && (!fallbackKey || matched.length > fallbackKey.length)) {
      fallbackKey = matched;
    }
  }
  if (fallbackKey) {
    return fallbackKey;
  }
  const urlKey = new URL(url).searchParams.get('key');
  if (urlKey && keys.includes(urlKey)) {
    return urlKey;
  }
  return undefined;
}

/** 把 Key 从请求头与 URL 中替换掉 */
export function rewriteRequestKey(
  url: string,
  headers: Headers,
  from: string,
  to: string,
): { url: string; headers: Headers } {
  const nextHeaders = new Headers(headers);
  for (const name of EXACT_KEY_HEADERS) {
    const value = nextHeaders.get(name);
    if (!value) {
      continue;
    }
    // info 精确头先整值交换；非标准方案（如 Token 前缀）回退到词边界替换
    const replaced = rewriteExactHeaderValue(value, from, to) ?? replaceBoundedKey(value, from, to);
    if (replaced !== value) {
      nextHeaders.set(name, replaced);
    }
  }
  for (const [name, value] of [...nextHeaders.entries()]) {
    const lowerName = name.toLowerCase();
    if ((EXACT_KEY_HEADERS as readonly string[]).includes(lowerName)) {
      continue;
    }
    if (!FALLBACK_KEY_HEADERS.has(lowerName)) {
      continue;
    }
    const replaced = replaceBoundedKey(value, from, to);
    if (replaced !== value) {
      nextHeaders.set(name, replaced);
    }
  }
  let nextUrl = url;
  try {
    const parsed = new URL(url);
    if (parsed.searchParams.get('key') === from) {
      parsed.searchParams.set('key', to);
      nextUrl = parsed.toString();
    }
  } catch {
    // info 非标准 URL：只改写请求头
  }
  return { url: nextUrl, headers: nextHeaders };
}

/** 构造实际发送的 Request */
export function buildRequest(request: RotationRequest): Request {
  return new Request(request.url, {
    method: request.method,
    headers: request.headers,
    ...(request.body ? { body: request.body.slice(0) } : {}),
    ...(request.signal ? { signal: request.signal } : {}),
  });
}

/** 归一化输入与初始化参数 */
export async function normalizeRequest(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<RotationRequest | null> {
  const source =
    typeof input === 'string' || input instanceof URL
      ? new Request(input, init)
      : input;
  const method = (init?.method ?? source.method ?? 'GET').toUpperCase();
  const bodyless = method === 'GET' || method === 'HEAD';
  let body: ArrayBuffer | undefined;
  if (!bodyless) {
    const length = Number(source.headers.get('content-length') ?? '0');
    if (length > AUTH_ROTATION_MAX_BODY_BYTES) {
      return null;
    }
    body = await source.clone().arrayBuffer();
    if (body.byteLength > AUTH_ROTATION_MAX_BODY_BYTES) {
      return null;
    }
  }
  return {
    method,
    url: source.url,
    headers: new Headers(source.headers),
    ...(body ? { body } : {}),
    signal: init?.signal ?? source.signal ?? null,
  };
}
