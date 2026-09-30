/**
 * HTTP 头值字符集安全工具
 *
 * 背景：底层 HTTP 栈（undici / Chromium）要求请求头值必须是 Latin-1 单字节可表示的
 * ByteString。一旦头值里混入中文等非 Latin-1 字符，`Headers.set` 会当场抛出
 * `TypeError: Cannot convert argument to a ByteString ...`，且该抛出发生在
 * Electron `net` 模块内部的同步构造路径上，会冒泡成未捕获异常并掀翻主进程
 * （表现为窗口无响应、DevTools 端点零字节超时，而不是干脆退出）。
 *
 * 因此所有「由用户输入或配置拼装」的请求头都必须在发出前经过本模块过滤。
 */

/** 单个码点是否可由 Latin-1（单字节）表示 */
function isLatin1CodePoint(codePoint: number): boolean {
  return codePoint <= 0xff;
}

/**
 * 判断字符串是否为安全的 HTTP 头值（全部码点 ≤ 0xFF）
 *
 * 采用码点遍历而非正则 `/[^\x00-\x7F]/`，以便正确处理代理对（astral 平面字符）
 * 与 Latin-1 扩展区（如 é、ü）——后者是合法头值，不能被误杀。
 */
export function isLatin1HeaderValue(value: string): boolean {
  for (const char of value) {
    if (!isLatin1CodePoint(char.codePointAt(0) ?? 0)) {
      return false;
    }
  }
  return true;
}

/** 头值过滤结果 */
export interface SanitizeHeadersResult {
  /** 通过校验的请求头 */
  headers: Record<string, string>;
  /** 被剔除的条目（键 + 原始值），用于日志与告警 */
  dropped: Array<{ name: string; value: string }>;
}

/** 把任意形态的 headers 输入（对象 / 数组 / Headers）规范化为键值对列表 */
function toHeaderEntries(headers: unknown): Array<[string, string]> {
  // info 缺省或非对象直接视为空
  if (!headers || typeof headers !== 'object') {
    return [];
  }
  // info 二元数组形态 [[k, v], ...]
  if (Array.isArray(headers)) {
    return headers
      .filter((item): item is [string, string] => Array.isArray(item) && item.length >= 2)
      .map(([key, value]) => [String(key), String(value)]);
  }
  // info Headers 实例（渲染/主进程均有使用）
  const maybeHeaders = headers as Headers;
  if (typeof maybeHeaders.forEach === 'function' && typeof maybeHeaders.get === 'function') {
    const entries: Array<[string, string]> = [];
    maybeHeaders.forEach((value, key) => {
      entries.push([String(key), String(value)]);
    });
    return entries;
  }
  // info 普通对象
  return Object.entries(headers as Record<string, unknown>).map(([key, value]) => [
    String(key),
    String(value),
  ]);
}

/**
 * 过滤请求头：剔除键名或值含非 Latin-1 字符的条目
 *
 * @param headers 任意形态的请求头输入
 * @returns 通过校验的请求头 + 被剔除条目明细
 */
export function sanitizeLatin1Headers(headers: unknown): SanitizeHeadersResult {
  const result: SanitizeHeadersResult = { headers: {}, dropped: [] };
  for (const [name, value] of toHeaderEntries(headers)) {
    if (!isLatin1HeaderValue(name) || !isLatin1HeaderValue(value)) {
      result.dropped.push({ name, value });
      continue;
    }
    result.headers[name] = value;
  }
  return result;
}

/**
 * 断言请求头全部可安全发送；不合法时抛出可被业务层 try/catch 捕获的普通 Error
 *
 * 与「直接抛 TypeError 让它冒泡成未捕获异常」不同，这里抛出的错误会被调用方的
 * 错误处理接住，从而只让单个请求失败，而不是中断整个主进程。
 */
export function assertLatin1Headers(headers: unknown, context: string): void {
  const { dropped } = sanitizeLatin1Headers(headers);
  if (dropped.length > 0) {
    const detail = dropped
      .map((item) => `${item.name}=${JSON.stringify(item.value.slice(0, 40))}`)
      .join(', ');
    throw new Error(`${context}：请求头含非 Latin-1 字符，已阻止发送（${detail}）`);
  }
}

/** 把被剔除的请求头格式化为一行日志文本 */
export function formatDroppedHeaders(dropped: Array<{ name: string; value: string }>): string {
  return dropped
    .map((item) => `${item.name}=${JSON.stringify(item.value.slice(0, 60))}`)
    .join(', ');
}

/**
 * 判断异常是否为「非 Latin-1 头值」导致的 ByteString 转换失败
 *
 * 典型消息：`Cannot convert argument to a ByteString because the character at
 * index 0 has a value of 26426 which is greater than 255.`
 */
export function isByteStringHeaderError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }
  return error.name === 'TypeError' && error.message.includes('ByteString');
}
