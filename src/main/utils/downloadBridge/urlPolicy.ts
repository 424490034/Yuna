import dns from 'node:dns';
import net from 'node:net';
import path from 'node:path';
import ipaddr from 'ipaddr.js';
import { ALLOWED_DOWNLOAD_SCHEMES, LIMITS } from './constants';
import { BridgeError } from './errors';

/** 私网域名后缀 */
const PRIVATE_HOST_SUFFIXES = ['.local', '.localhost', '.internal', '.lan', '.home'];

/** 非法文件名字符表达式 */
const FILENAME_BAD_PATTERN = new RegExp(
  `[<>:"/\\\\|?*${String.fromCharCode(0)}-${String.fromCharCode(0x1f)}]`,
  'g',
);

/**
 * 判断是否为私网或回环地址
 * @param address IP 地址
 * @returns 是否为私网地址
 */
export const isPrivateAddress = (address: string): boolean => {
  let parsed: ipaddr.IPv4 | ipaddr.IPv6;
  try {
    parsed = ipaddr.parse(address);
  } catch {
    return true;
  }
  if (parsed.kind() === 'ipv6' && (parsed as ipaddr.IPv6).isIPv4MappedAddress()) {
    parsed = (parsed as ipaddr.IPv6).toIPv4Address();
  }
  return parsed.range() !== 'unicast';
};

/**
 * 判断主机名是否指向私网
 * @param hostname 主机名
 * @returns 是否私网
 */
export const isPrivateHostname = (hostname: string): boolean => {
  const normalized = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!normalized) {
    return true;
  }
  if (normalized === 'localhost' || normalized === 'localhost.localdomain') {
    return true;
  }
  if (net.isIP(normalized) !== 0) {
    return isPrivateAddress(normalized);
  }
  return PRIVATE_HOST_SUFFIXES.some(
    (suffix) => normalized === suffix.slice(1) || normalized.endsWith(suffix),
  );
};

/** DNS 解析函数类型 */
export type HostResolver = (hostname: string) => Promise<string[]>;

/**
 * 默认 DNS 解析
 * @param hostname 主机名
 * @returns 解析出的地址列表
 */
export const resolveHostAddresses: HostResolver = async (hostname) => {
  const records = await dns.promises.lookup(hostname, { all: true, verbatim: true });
  return records.map((record) => record.address);
};

/**
 * 校验下载 URL 的协议与目标地址
 * @param rawUrl 原始 URL
 * @param options 校验选项
 * @returns 解析后的 URL
 */
export const assertSafeDownloadUrl = async (
  rawUrl: string,
  options: { resolveHost?: HostResolver; allowPrivateHosts?: boolean } = {},
): Promise<URL> => {
  if (typeof rawUrl !== 'string' || rawUrl.length === 0 || rawUrl.length > LIMITS.url) {
    throw new BridgeError('invalid-url', '下载地址长度不合法', 400);
  }
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new BridgeError('invalid-url', '下载地址无法解析', 400);
  }
  if (
    !ALLOWED_DOWNLOAD_SCHEMES.includes(
      url.protocol as (typeof ALLOWED_DOWNLOAD_SCHEMES)[number],
    )
  ) {
    // info 协议不支持独立成错误码，便于扩展识别并回退浏览器原生下载
    throw new BridgeError(
      'unsupported-protocol',
      '不支持的下载协议',
      400,
      'INVALID_URL_SCHEME',
    );
  }
  if (url.username || url.password) {
    throw new BridgeError('invalid-url', '下载地址不允许携带凭据', 400);
  }
  if (url.protocol === 'magnet:') {
    const xt = url.searchParams.get('xt');
    if (!xt || !/^urn:(btih|btmh):/i.test(xt)) {
      throw new BridgeError('invalid-url', '磁力链接缺少有效 xt 参数', 400);
    }
    return url;
  }
  if (options.allowPrivateHosts) {
    return url;
  }
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  if (!hostname) {
    throw new BridgeError('invalid-url', '下载地址缺少主机名', 400);
  }
  if (isPrivateHostname(hostname)) {
    throw new BridgeError('private-url', '拒绝访问私网或回环地址', 403);
  }
  if (net.isIP(hostname) === 0) {
    const resolver = options.resolveHost ?? resolveHostAddresses;
    let addresses: string[];
    try {
      addresses = await resolver(hostname);
    } catch {
      throw new BridgeError('invalid-url', '下载地址域名解析失败', 400);
    }
    if (addresses.length === 0 || addresses.some(isPrivateAddress)) {
      throw new BridgeError('private-url', '域名解析结果包含私网地址', 403);
    }
  }
  return url;
};

/**
 * 清理远程文件名
 * @param input 原始文件名
 * @returns 安全文件名
 */
export const sanitizeFilename = (input: string | undefined): string | undefined => {
  if (!input) {
    return undefined;
  }
  const base = path.basename(input.replace(/\\/g, '/'));
  const cleaned = base
    .replace(FILENAME_BAD_PATTERN, '_')
    .replace(/^[.\s]+|[.\s]+$/g, '')
    .slice(0, LIMITS.filename);
  if (!cleaned) {
    return undefined;
  }
  return /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i.test(cleaned)
    ? `_${cleaned}`
    : cleaned;
};

/**
 * 清理 User-Agent
 * @param value 原始值
 * @returns 安全值
 */
export const sanitizeUserAgent = (value: unknown): string | undefined => {
  if (typeof value !== 'string') {
    return undefined;
  }
  const cleaned = value.replace(/[\r\n]/g, '').trim();
  return cleaned && cleaned.length <= LIMITS.userAgent ? cleaned : undefined;
};

/**
 * 清理 Referer
 * @param value 原始值
 * @returns 安全值
 */
export const sanitizeReferer = (value: unknown): string | undefined => {
  if (typeof value !== 'string' || value.length > LIMITS.referer) {
    return undefined;
  }
  try {
    const url = new URL(value);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return undefined;
    }
    if (url.username || url.password || isPrivateHostname(url.hostname)) {
      return undefined;
    }
    return url.toString();
  } catch {
    return undefined;
  }
};

/**
 * 记录日志时脱敏 URL（仅保留协议）
 * @param rawUrl 原始 URL
 * @returns 脱敏文本
 */
export const redactUrlForLog = (rawUrl: string): string => {
  try {
    return new URL(rawUrl).protocol;
  } catch {
    return 'invalid:';
  }
};
