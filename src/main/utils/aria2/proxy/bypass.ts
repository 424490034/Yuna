import { BlockList, isIP } from 'node:net';

/** 代理路由决策 */
export type ProxyRouteDecision = 'direct' | 'proxy' | 'unsupported';

/**
 * 判断主机是否命中绕过列表
 * @param hostname 主机
 * @param bypass 绕过列表
 * @returns 是否绕过代理
 */
export const isBypassedHost = (
  hostname: string,
  bypass: string[],
): boolean => {
  const host = hostname.replace(/^\[|\]$/g, '');
  for (const entry of bypass) {
    const value = entry.trim();
    if (!value) {
      continue;
    }
    const slash = value.indexOf('/');
    if (slash === -1) {
      if (value.startsWith('.') && isIP(host) === 0) {
        if (host.endsWith(value)) {
          return true;
        }
        continue;
      }
      if (host === value) {
        return true;
      }
      continue;
    }
    const bits = Number(value.slice(slash + 1));
    if (!Number.isInteger(bits) || bits < 0) {
      continue;
    }
    if (inCidr(value.slice(0, slash), host, bits)) {
      return true;
    }
  }
  return false;
};

/**
 * 判断主机是否位于 CIDR 网段
 * @param network 网段地址
 * @param hostname 主机
 * @param bits 掩码位数
 * @returns 是否位于网段
 */
const inCidr = (network: string, hostname: string, bits: number): boolean => {
  const networkFamily = isIP(network);
  if (networkFamily === 0 || networkFamily !== isIP(hostname)) {
    return false;
  }
  const type = networkFamily === 4 ? 'ipv4' : 'ipv6';
  const prefix = Math.min(bits, networkFamily === 4 ? 32 : 128);
  try {
    const block = new BlockList();
    block.addSubnet(network, prefix, type);
    return block.check(hostname, type);
  } catch {
    return false;
  }
};

/**
 * 判断目标地址是否应直连
 * @param target 目标 URL
 * @param bypass 绕过列表
 * @returns 路由决策
 */
export const decideProxyRoute = (
  target: string | URL,
  bypass: string[],
): ProxyRouteDecision => {
  let url: URL;
  try {
    url = typeof target === 'string' ? new URL(target) : target;
  } catch {
    return 'unsupported';
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return 'unsupported';
  }
  return isBypassedHost(url.hostname, bypass) ? 'direct' : 'proxy';
};
