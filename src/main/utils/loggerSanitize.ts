// info 日志脱敏与有界摘要核心：级别判断前置、超长内容截断、凭据替换

import { guardOutbound } from './aiRuntime/core/outboundGuardCore';

/** 单条日志值最大字符数（超长对象/错误只保留有界摘要） */
export const LOG_VALUE_MAX_CHARS = 4096;

/** 数组最多保留元素数 */
export const LOG_ARRAY_MAX_ITEMS = 50;

/** 对象最多保留键数 */
export const LOG_OBJECT_MAX_KEYS = 50;

/** 脱敏扫描前最大字符数（截断后不会进入日志正文） */
const LOG_SCAN_MAX_CHARS = 64 * 1024;

/** 嵌套最大深度 */
const LOG_VALUE_MAX_DEPTH = 4;

/** 日志级别名 */
export type LogLevelName =
  | 'error'
  | 'warn'
  | 'info'
  | 'verbose'
  | 'debug'
  | 'silly';

/** 级别权重（数值越大越详细） */
const LEVEL_WEIGHT: Record<LogLevelName, number> = {
  error: 0,
  warn: 1,
  info: 2,
  verbose: 3,
  debug: 4,
  silly: 5,
};

/** 当前文件日志级别：debug 默认关闭，仅显式环境开关开启 */
export const activeFileLevel: LogLevelName =
  process.env.YUNA_LOG_DEBUG === '1' ? 'debug' : 'info';

/** 判断指定级别是否启用（昂贵序列化前先判断） */
export function isLogLevelEnabled(level: LogLevelName): boolean {
  return LEVEL_WEIGHT[level] <= LEVEL_WEIGHT[activeFileLevel];
}

/** 是否启用 debug 级别 */
export const isDebugLogEnabled = (): boolean => isLogLevelEnabled('debug');

/** 截断超长文本并标记省略字符数 */
function truncateText(text: string, maxChars: number): string {
  if (text.length <= maxChars) {
    return text;
  }
  return `${text.slice(0, maxChars)}...[truncated ${text.length - maxChars} chars]`;
}

/** 日志出口统一过外发闸（命中凭据即脱敏，避免日志落盘泄露） */
function guardLogText(text: string): string {
  return guardOutbound({
    text,
    channel: 'log',
    policy: { defaultAction: 'redact' },
  }).text;
}

/** 清洗并截断单段文本（先限制扫描长度，再脱敏与摘要） */
function cleanLogText(text: string): string {
  const scanText =
    text.length > LOG_SCAN_MAX_CHARS ? text.slice(0, LOG_SCAN_MAX_CHARS) : text;
  return truncateText(guardLogText(scanText), LOG_VALUE_MAX_CHARS);
}

/** 递归清洗日志参数中的凭据（字符串/数组/对象/错误），并对超长内容做有界摘要 */
export function sanitizeLogValue(value: unknown, depth = 0): unknown {
  if (depth > LOG_VALUE_MAX_DEPTH) {
    return '[depth-limit]';
  }
  if (typeof value === 'string') {
    return cleanLogText(value);
  }
  if (value instanceof Error) {
    const cleaned = new Error(cleanLogText(value.message));
    cleaned.name = value.name;
    cleaned.stack = value.stack ? cleanLogText(value.stack) : undefined;
    return cleaned;
  }
  if (Array.isArray(value)) {
    const items = value
      .slice(0, LOG_ARRAY_MAX_ITEMS)
      .map((item) => sanitizeLogValue(item, depth + 1));
    if (value.length > LOG_ARRAY_MAX_ITEMS) {
      items.push(`[truncated ${value.length - LOG_ARRAY_MAX_ITEMS} items]`);
    }
    return items;
  }
  if (value && typeof value === 'object') {
    const entries = Object.entries(value);
    const result: Record<string, unknown> = {};
    for (const [key, item] of entries.slice(0, LOG_OBJECT_MAX_KEYS)) {
      result[key] = sanitizeLogValue(item, depth + 1);
    }
    if (entries.length > LOG_OBJECT_MAX_KEYS) {
      result.__truncatedKeys = `[truncated ${
        entries.length - LOG_OBJECT_MAX_KEYS
      } keys]`;
    }
    return result;
  }
  return value;
}

/** 序列化为有界日志文本（失败时降级占位） */
export function stringifyLogValue(value: unknown): string {
  try {
    return JSON.stringify(sanitizeLogValue(value));
  } catch {
    return '[unserializable]';
  }
}
