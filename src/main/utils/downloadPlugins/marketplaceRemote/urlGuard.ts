import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { isPrivateAddress } from '../sandbox/httpGuard';

/** 私有或本地地址错误消息 */
export const PRIVATE_REMOTE_ADDRESS_MESSAGE = '禁止访问私有或本地地址';

/** 主机解析函数 */
export type ResolveHost = (hostname: string) => Promise<string[]>;

/** 默认主机解析，返回全部地址 */
export const defaultResolveHost: ResolveHost = async (hostname) => {
  const records = await lookup(hostname, { all: true, verbatim: true });
  return records.map((record) => record.address);
};

/** 判断域名是否为本地保留名 */
const isLocalHostname = (hostname: string): boolean =>
  hostname === 'localhost' ||
  hostname.endsWith('.localhost') ||
  hostname.endsWith('.local') ||
  hostname === 'metadata.google.internal';

/**
 * 校验远程市场地址可公开访问
 * 仅允许 HTTPS，禁止凭据、私有 IP 与本地域名，并对域名解析结果做私网校验。
 * @param raw 原始地址
 * @param resolveHost 可注入的主机解析
 * @returns 解析后的地址
 */
export const assertPublicRemoteUrl = async (
  raw: string,
  resolveHost: ResolveHost = defaultResolveHost,
): Promise<URL> => {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('远程市场地址不合法');
  }
  if (url.protocol !== 'https:') {
    throw new Error('远程市场地址必须使用 HTTPS');
  }
  if (url.username || url.password) {
    throw new Error('远程市场地址不能包含凭据');
  }
  const hostname = url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (isIP(hostname)) {
    if (isPrivateAddress(hostname)) {
      throw new Error(PRIVATE_REMOTE_ADDRESS_MESSAGE);
    }
    return url;
  }
  const normalized = hostname.toLowerCase();
  if (isLocalHostname(normalized)) {
    throw new Error(PRIVATE_REMOTE_ADDRESS_MESSAGE);
  }
  let records: string[];
  try {
    records = await resolveHost(normalized);
  } catch {
    throw new Error('远程市场地址无法解析');
  }
  if (records.length === 0) {
    throw new Error('远程市场地址无法解析');
  }
  if (records.some((address) => isPrivateAddress(address))) {
    throw new Error(PRIVATE_REMOTE_ADDRESS_MESSAGE);
  }
  return url;
};
