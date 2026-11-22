import { HttpError } from './errors';

/** 单个地址最大长度 */
const MAX_URI_LENGTH = 16384;

/** 地址校验选项 */
export interface UriPolicyOptions {
  /** 允许的协议 */
  allowedSchemes: string[];
  /** 单次最多任务数 */
  maxTasks: number;
}

/**
 * 判断字符串是否包含控制字符
 * @param value 待检查字符串
 * @returns 是否包含控制字符
 */
const hasControlChars = (value: string): boolean => {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 31 || code === 127) {
      return true;
    }
  }
  return false;
};

/**
 * 去掉协议冒号得到协议名
 * @param uri 下载地址
 * @returns 协议名
 */
const schemeOf = (uri: string): string => {
  const index = uri.indexOf(':');
  if (index <= 0) {
    return '';
  }
  return uri.slice(0, index).toLowerCase();
};

/**
 * 校验单个下载地址
 * @param uri 下载地址
 * @param allowedSchemes 允许的协议
 * @returns 校验通过的地址
 */
export const normalizeUri = (
  uri: string,
  allowedSchemes: string[],
): string => {
  const value = uri.trim();
  if (!value) {
    throw new HttpError(400, 'INVALID_URI', '下载地址不能为空');
  }
  if (value.length > MAX_URI_LENGTH) {
    throw new HttpError(400, 'INVALID_URI', '下载地址过长');
  }
  if (hasControlChars(value)) {
    throw new HttpError(400, 'INVALID_URI', '下载地址包含非法控制字符');
  }

  const scheme = schemeOf(value);
  if (!allowedSchemes.includes(scheme)) {
    throw new HttpError(
      400,
      'UNSUPPORTED_URI_SCHEME',
      `不支持的下载协议：${scheme || 'unknown'}`,
    );
  }

  if (scheme === 'magnet') {
    if (!/^magnet:\?xt=urn:/i.test(value)) {
      throw new HttpError(400, 'INVALID_URI', 'magnet 地址缺少 xt 参数');
    }
    return value;
  }

  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new HttpError(400, 'INVALID_URI', `下载地址格式错误：${value}`);
  }
  if (parsed.protocol.slice(0, -1).toLowerCase() !== scheme) {
    throw new HttpError(400, 'INVALID_URI', `下载地址协议不一致：${value}`);
  }
  if (!parsed.hostname) {
    throw new HttpError(400, 'INVALID_URI', `下载地址缺少主机名：${value}`);
  }
  return parsed.toString();
};

/**
 * 按归一化地址去重并保留首次出现顺序
 * @param uris 归一化地址列表
 * @returns 去重后的地址列表
 */
export const dedupeUris = (uris: readonly string[]): string[] => {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const uri of uris) {
    if (seen.has(uri)) {
      continue;
    }
    seen.add(uri);
    result.push(uri);
  }
  return result;
};

/**
 * 校验并归一化地址列表
 * @param input 原始输入
 * @param options 校验选项
 * @returns 归一化后的地址列表
 */
export const normalizeUris = (
  input: unknown,
  options: UriPolicyOptions,
): string[] => {
  if (!Array.isArray(input) || input.length === 0) {
    throw new HttpError(400, 'INVALID_URI_LIST', '下载地址列表不能为空');
  }
  if (input.length > options.maxTasks) {
    throw new HttpError(
      400,
      'TOO_MANY_URIS',
      `单次最多添加 ${options.maxTasks} 个任务`,
    );
  }

  const result: string[] = [];
  for (const item of input) {
    if (typeof item !== 'string') {
      throw new HttpError(400, 'INVALID_URI', '下载地址必须为字符串');
    }
    result.push(normalizeUri(item, options.allowedSchemes));
  }
  return result;
};
