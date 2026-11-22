import { HttpError } from '../errors';
import type { TrackerTransport } from './types';

/** 允许探测的协议 */
const PROBE_PROTOCOLS = new Set(['http:', 'https:', 'udp:']);

/**
 * 解析 Tracker 探测地址，阻止账号信息与非法协议
 * @param raw 原始地址
 * @returns 解析后的 URL
 */
export const parseProbeUrl = (raw: string): URL => {
  const value = raw.trim();
  if (!value) {
    throw new HttpError(400, 'INVALID_TRACKER_URL', 'Tracker 地址不能为空');
  }
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new HttpError(
      400,
      'INVALID_TRACKER_URL',
      `Tracker 地址格式错误：${value}`,
    );
  }
  if (!PROBE_PROTOCOLS.has(parsed.protocol)) {
    throw new HttpError(
      400,
      'INVALID_TRACKER_URL',
      `Tracker 协议仅支持 udp/http/https：${parsed.protocol}`,
    );
  }
  if (!parsed.hostname) {
    throw new HttpError(400, 'INVALID_TRACKER_URL', 'Tracker 地址缺少主机名');
  }
  if (parsed.username || parsed.password) {
    throw new HttpError(
      400,
      'INVALID_TRACKER_URL',
      'Tracker 地址不能包含账号信息',
    );
  }
  return parsed;
};

/**
 * 读取地址的传输协议
 * @param parsed 解析后的 URL
 * @returns 传输协议
 */
export const toTransport = (parsed: URL): TrackerTransport => {
  if (parsed.protocol === 'udp:') {
    return 'udp';
  }
  return parsed.protocol === 'https:' ? 'https' : 'http';
};

/**
 * 判断协议是否为 HTTP 系
 * @param parsed 解析后的 URL
 * @returns 是否为 HTTP/HTTPS
 */
export const isHttpUrl = (parsed: URL): boolean =>
  parsed.protocol === 'http:' || parsed.protocol === 'https:';

/**
 * 去除 IPv6 地址的方括号
 * @param hostname 主机名
 * @returns 原始主机
 */
export const unwrapHostname = (hostname: string): string =>
  hostname.startsWith('[') && hostname.endsWith(']')
    ? hostname.slice(1, -1)
    : hostname;
