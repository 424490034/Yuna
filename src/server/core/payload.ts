import { HttpError } from './errors';

/** torrent base64 解码后最大字节数，需低于全局 JSON 100KB 体积上限 */
export const MAX_TORRENT_BYTES = 64 * 1024;

/** metalink base64 解码后最大字节数 */
export const MAX_METALINK_BYTES = 64 * 1024;

/** data URL 前缀 */
const DATA_URL_PREFIX = /^data:[^,]*;base64,/i;

/** 严格 base64 字符集 */
const BASE64_PATTERN = /^[A-Za-z0-9+/]*={0,2}$/;

/** base64 解析选项 */
export interface Base64PayloadOptions {
  /** 字段名，用于错误提示 */
  field: string;
  /** 解码后最大字节数 */
  maxBytes: number;
}

/**
 * 校验并归一化 base64 负载
 * @param value 原始字段值
 * @param options 校验选项
 * @returns 去除 data URL 前缀后的规范 base64
 */
export const readBase64Payload = (
  value: unknown,
  options: Base64PayloadOptions,
): string => {
  if (typeof value !== 'string') {
    throw new HttpError(
      400,
      'INVALID_BASE64',
      `${options.field} 必须为 base64 字符串`,
    );
  }
  const stripped = value.trim().replace(DATA_URL_PREFIX, '');
  if (!stripped) {
    throw new HttpError(400, 'EMPTY_PAYLOAD', `${options.field} 不能为空`);
  }
  if (
    stripped.length % 4 !== 0 ||
    !BASE64_PATTERN.test(stripped) ||
    stripped.startsWith('=')
  ) {
    throw new HttpError(
      400,
      'INVALID_BASE64',
      `${options.field} 不是合法的 base64`,
    );
  }

  const padding = stripped.endsWith('==')
    ? 2
    : stripped.endsWith('=')
      ? 1
      : 0;
  const byteLength = (stripped.length / 4) * 3 - padding;
  if (byteLength > options.maxBytes) {
    throw new HttpError(
      413,
      'PAYLOAD_TOO_LARGE',
      `${options.field} 超过上限 ${options.maxBytes} 字节`,
    );
  }

  const decoded = Buffer.from(stripped, 'base64');
  if (decoded.length === 0) {
    throw new HttpError(400, 'EMPTY_PAYLOAD', `${options.field} 不能为空`);
  }
  if (decoded.toString('base64') !== stripped) {
    throw new HttpError(
      400,
      'INVALID_BASE64',
      `${options.field} 不是合法的 base64`,
    );
  }
  return stripped;
};
