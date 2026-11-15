import type {
  DownloadPluginCapabilityName,
  DownloadPluginHttpRequest,
  DownloadPluginLogLevel,
  DownloadPluginNotifyEvent,
} from '../types';
import type { SandboxHostContext } from './hostBridge';

/** 最大字符串字段长度 */
export const MAX_TEXT_LENGTH = 4000;

/** 最大键名长度 */
export const MAX_KEY_LENGTH = 256;

/** 最大存储值长度 */
export const MAX_VALUE_LENGTH = 64 * 1024;

/** 最大请求体长度 */
const MAX_HTTP_BODY_LENGTH = 256 * 1024;

/** 最大请求头数量 */
const MAX_HTTP_HEADERS = 32;

/** 最大 HTTP 超时 */
const MAX_HTTP_TIMEOUT_MS = 10_000;

/** 判断是否为普通对象 */
export const isRecord = (
  value: unknown,
): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** 解析载荷对象 */
export const readPayload = (payloadJson: string): Record<string, unknown> => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(payloadJson || '{}');
  } catch {
    throw new Error('沙箱载荷不是合法 JSON');
  }
  if (!isRecord(parsed)) {
    throw new Error('沙箱载荷必须为对象');
  }
  return parsed;
};

/** 读取受限字符串 */
export const readString = (
  value: unknown,
  field: string,
  maxLength = MAX_TEXT_LENGTH,
): string => {
  if (typeof value !== 'string') {
    throw new Error(`字段 ${field} 必须为字符串`);
  }
  if (value.length > maxLength) {
    throw new Error(`字段 ${field} 超过长度限制`);
  }
  if (value.includes('\0')) {
    throw new Error(`字段 ${field} 包含非法字符`);
  }
  return value;
};

/** 读取日志级别 */
export const readLogLevel = (value: unknown): DownloadPluginLogLevel => {
  if (value === 'info' || value === 'warn' || value === 'error') {
    return value;
  }
  throw new Error(`日志级别不受支持：${String(value)}`);
};

/** 断言具备能力 */
export const assertPermission = (
  context: SandboxHostContext,
  permission: DownloadPluginCapabilityName,
): void => {
  if (!context.permissions.has(permission)) {
    throw new Error(`插件未声明该能力：${permission}`);
  }
};

/** 归一化 HTTP 请求 */
export const normalizeHttpRequest = (
  payload: Record<string, unknown>,
): DownloadPluginHttpRequest => {
  const url = readString(payload.url, 'url', 8192);
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('HTTP 请求地址不合法');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('HTTP 请求仅支持 http/https');
  }
  if (parsed.username || parsed.password) {
    throw new Error('HTTP 请求地址不能包含凭据');
  }
  const method =
    payload.method === undefined
      ? 'GET'
      : readString(payload.method, 'method', 8);
  if (method !== 'GET' && method !== 'HEAD' && method !== 'POST') {
    throw new Error(`HTTP 请求方法不受支持：${method}`);
  }
  const headers: Record<string, string> = {};
  if (payload.headers !== undefined) {
    if (!isRecord(payload.headers)) {
      throw new Error('HTTP 请求头必须为对象');
    }
    const entries = Object.entries(payload.headers);
    if (entries.length > MAX_HTTP_HEADERS) {
      throw new Error('HTTP 请求头数量超过限制');
    }
    entries.forEach(([name, value]) => {
      if (!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(name)) {
        throw new Error(`HTTP 请求头名称不合法：${name}`);
      }
      const text = readString(value, `headers.${name}`, 2048);
      if (/[\r\n]/.test(text)) {
        throw new Error(`HTTP 请求头包含换行：${name}`);
      }
      headers[name] = text;
    });
  }
  const body =
    payload.body === undefined
      ? undefined
      : readString(payload.body, 'body', MAX_HTTP_BODY_LENGTH);
  if (body && method !== 'POST') {
    throw new Error('仅 POST 请求允许携带请求体');
  }
  const timeoutMs =
    typeof payload.timeoutMs === 'number' && Number.isFinite(payload.timeoutMs)
      ? Math.min(
          MAX_HTTP_TIMEOUT_MS,
          Math.max(100, Math.floor(payload.timeoutMs)),
        )
      : MAX_HTTP_TIMEOUT_MS;
  return { url, method, headers, body, timeoutMs };
};

/** 归一化通知事件 */
export const normalizeNotifyEvent = (
  payload: Record<string, unknown>,
): DownloadPluginNotifyEvent => {
  if (!isRecord(payload.event)) {
    throw new Error('通知事件必须为对象');
  }
  const level = payload.event.level;
  if (
    level !== undefined &&
    level !== 'info' &&
    level !== 'warning' &&
    level !== 'error'
  ) {
    throw new Error(`通知级别不受支持：${String(level)}`);
  }
  return {
    title: readString(payload.event.title, 'event.title', 200),
    body: readString(payload.event.body, 'event.body', MAX_TEXT_LENGTH),
    level,
  };
};
