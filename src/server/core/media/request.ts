import fs from 'node:fs';
import path from 'node:path';
import { MediaError } from './errors';
import type { MediaCreateInput, MediaDownloadKind } from './types';

/** 允许透传的请求头 */
const SAFE_HEADER_NAMES: ReadonlySet<string> = new Set([
  'accept',
  'accept-language',
  'origin',
  'range',
  'cookie',
]);

/** 最大请求头数量 */
const MAX_HEADER_COUNT = 8;

/** 请求头值最大长度 */
const MAX_HEADER_VALUE_LENGTH = 1024;

/** Referer 最大长度 */
const MAX_REFERER_LENGTH = 2048;

/** User-Agent 最大长度 */
const MAX_USER_AGENT_LENGTH = 512;

/** Cookie 最大数量 */
const MAX_COOKIE_COUNT = 100;

/** Cookie 头最大长度 */
const MAX_COOKIE_HEADER_LENGTH = 16 * 1024;

/** 文件名最大长度 */
const MAX_FILENAME_LENGTH = 180;

/** 输出扩展名 */
const OUTPUT_EXTENSION = '.mp4';

/** Windows 保留文件名 */
const RESERVED_FILENAME =
  /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

/**
 * 清理单行文本
 * @param value 原始值
 * @param maxLength 最大长度
 * @returns 清理后的文本或 undefined
 */
const cleanLine = (value: unknown, maxLength: number): string | undefined => {
  if (typeof value !== 'string') {
    return undefined;
  }
  const text = value.replace(/[\r\n]/g, '').trim();
  return text && text.length <= maxLength ? text : undefined;
};

/**
 * 规范化安全请求头
 * @param input 原始请求头
 * @returns 安全请求头
 */
export const sanitizeMediaHeaders = (
  input: Record<string, string> | undefined,
): Record<string, string> => {
  const result: Record<string, string> = {};
  for (const [name, value] of Object.entries(input ?? {})) {
    const normalized = name.toLowerCase();
    if (!SAFE_HEADER_NAMES.has(normalized) || result[normalized]) {
      continue;
    }
    const cleaned = cleanLine(value, MAX_HEADER_VALUE_LENGTH);
    if (cleaned) {
      result[normalized] = cleaned;
    }
    if (Object.keys(result).length >= MAX_HEADER_COUNT) {
      break;
    }
  }
  return result;
};

/**
 * 构建请求头
 * @param input 创建请求
 * @returns 请求头
 */
export const buildMediaHeaders = (
  input: MediaCreateInput,
): Record<string, string> => {
  const headers = sanitizeMediaHeaders(input.headers);
  const referrer = cleanLine(input.referrer, MAX_REFERER_LENGTH);
  if (referrer) {
    try {
      const parsed = new URL(referrer);
      if (
        (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
        !parsed.username &&
        !parsed.password
      ) {
        headers.referer = parsed.toString();
      }
    } catch {
      /* 非法来源页面直接忽略 */
    }
  }
  const userAgent = cleanLine(input.userAgent, MAX_USER_AGENT_LENGTH);
  if (userAgent) {
    headers['user-agent'] = userAgent;
  }
  if (!headers.cookie && input.cookies && input.cookies.length > 0) {
    const pairs: string[] = [];
    for (const cookie of input.cookies.slice(0, MAX_COOKIE_COUNT)) {
      const name = cleanLine(cookie.name, 128);
      const value = cleanLine(cookie.value, 1024);
      if (name && value) {
        pairs.push(`${name}=${value}`);
      }
    }
    const cookie = pairs.join('; ');
    if (cookie && cookie.length <= MAX_COOKIE_HEADER_LENGTH) {
      headers.cookie = cookie;
    }
  }
  return headers;
};

/**
 * 推断媒体类型
 * @param input 创建请求
 * @returns 媒体类型
 */
export const resolveMediaKind = (input: MediaCreateInput): MediaDownloadKind => {
  if (input.kind === 'hls' || input.kind === 'dash') {
    return input.kind;
  }
  let pathname: string;
  try {
    pathname = new URL(input.url).pathname.toLowerCase();
  } catch {
    throw new MediaError(
      400,
      'MEDIA_INVALID_REQUEST',
      '媒体地址无法解析',
      'media-invalid-request',
    );
  }
  if (pathname.endsWith('.mpd')) {
    return 'dash';
  }
  if (pathname.endsWith('.m3u8')) {
    return 'hls';
  }
  throw new MediaError(
    400,
    'MEDIA_INVALID_REQUEST',
    '无法识别媒体类型，请在 kind 中显式指定',
    'media-invalid-request',
  );
};

/**
 * 替换控制字符
 * @param value 原始文本
 * @returns 替换后的文本
 */
const stripControlCharacters = (value: string): string =>
  Array.from(value)
    .map((char) => (char.codePointAt(0) ?? 0) < 0x20 ? '_' : char)
    .join('');

/**
 * 清理输出文件名
 * @param filename 原始文件名
 * @param url 清单地址
 * @returns 输出文件名
 */
export const resolveOutputFilename = (
  filename: string | undefined,
  url: string,
): string => {
  const fallback = (() => {
    try {
      return path.basename(new URL(url).pathname);
    } catch {
      return 'media';
    }
  })();
  const raw = stripControlCharacters(filename || fallback || 'media')
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/^[.\s]+|[.\s]+$/g, '')
    .replace(/\.(m3u8|mpd)$/i, '')
    .replace(/\.(mp4|mkv|ts)$/i, '');
  const base = raw.slice(0, MAX_FILENAME_LENGTH) || 'media';
  return `${RESERVED_FILENAME.test(base) ? '_' : ''}${base}${OUTPUT_EXTENSION}`;
};

/**
 * 选择不冲突的输出路径
 * @param dir 目标目录
 * @param filename 文件名
 * @param reserved 已预留路径
 * @returns 输出路径
 */
export const resolveOutputPath = (
  dir: string,
  filename: string,
  reserved: ReadonlySet<string>,
): string => {
  const extension = path.extname(filename);
  const base = filename.slice(0, filename.length - extension.length);
  let candidate = path.join(dir, filename);
  let index = 1;
  while (fs.existsSync(candidate) || reserved.has(candidate)) {
    candidate = path.join(dir, `${base} (${index})${extension}`);
    index += 1;
  }
  return candidate;
};
