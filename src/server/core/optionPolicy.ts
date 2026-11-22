import { HttpError } from './errors';
import {
  SeedTargetError,
  normalizeSeedOptionValues,
} from '../../main/utils/aria2/seedTarget';

/** 禁止透传的选项，避免命令执行与路径逃逸 */
const BLOCKED_KEYS = new Set([
  'dir',
  'out',
  'input-file',
  'save-session',
  'save-session-interval',
  'log',
  'conf-path',
  'dht-file-path',
  'dht-file-path6',
  'dht-listen-port',
]);

/** 禁止透传的选项前缀 */
const BLOCKED_PREFIXES = ['on-', 'rpc-'];

/** 选项值最大长度 */
const MAX_OPTION_VALUE_LENGTH = 4096;

/** 单次最多透传选项数 */
const MAX_OPTION_COUNT = 50;

/**
 * 将选项名转为 kebab-case
 * @param key 原始选项名
 * @returns 规范化选项名
 */
const toKebabKey = (key: string): string => {
  return key
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/[_\s]+/g, '-')
    .toLowerCase();
};

/**
 * 判断选项是否被禁止
 * @param key 规范化选项名
 * @returns 是否禁止
 */
const isBlockedKey = (key: string): boolean => {
  if (BLOCKED_KEYS.has(key)) {
    return true;
  }
  return BLOCKED_PREFIXES.some((prefix) => key.startsWith(prefix));
};

/**
 * 归一化单个选项值
 * @param key 选项名
 * @param value 原始值
 * @returns 字符串值
 */
const normalizeValue = (key: string, value: unknown): string => {
  if (
    typeof value !== 'string' &&
    typeof value !== 'number' &&
    typeof value !== 'boolean'
  ) {
    throw new HttpError(400, 'INVALID_OPTION', `选项 ${key} 的值类型不支持`);
  }
  const text = String(value);
  if (text.length > MAX_OPTION_VALUE_LENGTH) {
    throw new HttpError(400, 'INVALID_OPTION', `选项 ${key} 的值过长`);
  }
  return text;
};

/**
 * 校验并过滤 aria2 附加选项
 * @param input 原始选项对象
 * @returns 安全选项
 */
export const sanitizeOptions = (
  input: unknown,
): Record<string, string> => {
  if (input === undefined || input === null) {
    return {};
  }
  if (typeof input !== 'object' || Array.isArray(input)) {
    throw new HttpError(400, 'INVALID_OPTION', 'options 必须为对象');
  }

  const entries = Object.entries(input as Record<string, unknown>);
  if (entries.length > MAX_OPTION_COUNT) {
    throw new HttpError(400, 'INVALID_OPTION', 'options 数量过多');
  }

  const result: Record<string, string> = {};
  for (const [rawKey, rawValue] of entries) {
    const key = toKebabKey(rawKey);
    if (!/^[a-z0-9][a-z0-9-]*$/.test(key)) {
      throw new HttpError(400, 'INVALID_OPTION', `非法选项名：${rawKey}`);
    }
    if (isBlockedKey(key)) {
      throw new HttpError(400, 'BLOCKED_OPTION', `不允许设置选项：${key}`);
    }
    result[key] = normalizeValue(key, rawValue);
  }
  try {
    return normalizeSeedOptionValues(result) as Record<string, string>;
  } catch (error) {
    if (error instanceof SeedTargetError) {
      throw new HttpError(400, 'INVALID_SEED_TARGET', error.message);
    }
    throw error;
  }
};
