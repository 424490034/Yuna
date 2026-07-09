import { lookup as dnsLookup } from 'dns';
import { promisify } from 'util';
import type { LookupAddress } from 'dns';

// info DNS 解析 promisified
const dnsLookupAsync = promisify(dnsLookup) as (
  hostname: string,
  options: { all: boolean },
) => Promise<LookupAddress[]>;

// info 内网主机后缀黑名单(覆盖 RFC 6761/2606 保留域 + 常见 mDNS)
const PRIVATE_HOST_SUFFIXES = [
  '.localhost',
  '.local',
  '.internal',
  '.test',
  '.example',
  '.invalid',
  '.home',
  '.lan',
  '.home.arpa',
] as const;

// info 将 hostname 解析为 IP 列表(失败返回空数组)
const resolveHostname = async (hostname: string): Promise<string[]> => {
  try {
    const addresses = await dnsLookupAsync(hostname, { all: true });

    return addresses.map((addr) => addr.address);
  } catch {
    return [];
  }
};

// info 将 IPv4 字符串解析为 32 位整数(支持十进制/八进制/十六进制/压缩形式)
const parseIPv4ToInt = (hostname: string): number | null => {
  // info 仅由数字和点组成
  if (!/^[\d.]+$/.test(hostname)) {
    return null;
  }

  const parts = hostname.split('.');

  // info 超过 4 段无效
  if (parts.length > 4) {
    return null;
  }

  let result = 0;
  // info 最后一段允许是 32 位整数(单段数字 IP)
  for (let i = 0; i < parts.length - 1; i += 1) {
    const part = parts[i];
    // info 中间段必须是十进制 0-255
    if (!/^\d+$/.test(part)) {
      return null;
    }
    const num = Number.parseInt(part, 10);
    if (num < 0 || num > 255) {
      return null;
    }
    result = (result << 8) | num;
  }

  const lastPart = parts[parts.length - 1];
  // info 最后一段:支持十进制 / 八进制(0开头) / 十六进制(0x开头)
  let lastNum: number;
  if (/^0x[0-9a-f]+$/i.test(lastPart)) {
    lastNum = Number.parseInt(lastPart, 16);
  } else if (/^0\d+$/.test(lastPart)) {
    lastNum = Number.parseInt(lastPart, 8);
  } else if (/^\d+$/.test(lastPart)) {
    lastNum = Number.parseInt(lastPart, 10);
  } else {
    return null;
  }

  // info 最后一段不能超过 32 位无符号整数
  if (lastNum < 0 || lastNum > 0xffffffff) {
    return null;
  }

  // info 拆分为 4 字节并补齐
  const bytes = [0, 0, 0, 0];
  let remaining = lastNum;
  for (let i = 3; i >= parts.length - 1; i -= 1) {
    bytes[i] = remaining & 0xff;
    remaining = Math.floor(remaining / 256);
  }
  if (remaining > 0) {
    return null;
  }
  for (let i = 0; i < parts.length - 1; i += 1) {
    bytes[i] = (result >> (8 * (parts.length - 2 - i))) & 0xff;
  }

  return ((bytes[0] << 24) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3]) >>> 0;
};

// info IPv4 数值是否属于私有/回环/链路本地段
const isPrivateIPv4Int = (ipInt: number): boolean => {
  // info 0.0.0.0/8
  if ((ipInt >>> 24) === 0) {
    return true;
  }
  // info 10.0.0.0/8
  if ((ipInt >>> 24) === 10) {
    return true;
  }
  // info 127.0.0.0/8
  if ((ipInt >>> 24) === 127) {
    return true;
  }
  // info 169.254.0.0/16
  if ((ipInt >>> 16) === ((169 << 8) | 254)) {
    return true;
  }
  // info 172.16.0.0/12
  if ((ipInt >>> 20) === ((172 << 4) | 1)) {
    return true;
  }
  // info 192.168.0.0/16
  if ((ipInt >>> 16) === ((192 << 8) | 168)) {
    return true;
  }
  // info 224.0.0.0/4 (组播)
  if ((ipInt >>> 28) === 14) {
    return true;
  }
  // info 240.0.0.0/4 (保留)
  if ((ipInt >>> 28) === 15) {
    return true;
  }

  return false;
};

// info 检查 IPv4 字符串是否属于私有段
const isPrivateIPv4 = (hostname: string): boolean => {
  const ipInt = parseIPv4ToInt(hostname);

  if (ipInt === null) {
    return false;
  }

  return isPrivateIPv4Int(ipInt);
};

// info 检查 IPv6 地址是否属于私有/回环/链路本地段
const isPrivateIPv6 = (hostname: string): boolean => {
  const lower = hostname.toLowerCase();

  // info 回环
  if (lower === '::1') {
    return true;
  }
  // info 未指定
  if (lower === '::') {
    return true;
  }
  // info 链路本地 fe80::/10
  if (lower.startsWith('fe80:') || lower.startsWith('fe9') || lower.startsWith('fea') || lower.startsWith('feb')) {
    return true;
  }
  // info 唯一本地 fc00::/7
  if (lower.startsWith('fc') || lower.startsWith('fd')) {
    return true;
  }
  // info IPv4 映射 IPv6 ::ffff:x.x.x.x
  const v4MappedMatch = lower.match(/^::ffff:([\d.]+)$/);
  if (v4MappedMatch) {
    return isPrivateIPv4(v4MappedMatch[1]);
  }
  // info IPv4 兼容 IPv6 ::x.x.x.x
  const v4CompatMatch = lower.match(/^::([\d.]+)$/);
  if (v4CompatMatch) {
    return isPrivateIPv4(v4CompatMatch[1]);
  }

  return false;
};

// info 判断 hostname 是否为 IP 格式(IPv4 或 IPv6)
const isIpAddress = (hostname: string): boolean => {
  // info IPv6 必须用方括号包裹(URL 中)
  if (hostname.startsWith('[') && hostname.endsWith(']')) {
    return true;
  }
  // info IPv4 简单判定(数字和点)
  if (/^[\d.]+$/.test(hostname)) {
    return true;
  }
  // info 含冒号的 IPv6(无方括号也接受)
  if (hostname.includes(':')) {
    return true;
  }

  return false;
};

// info 判断 hostname 是否为 unsafe(私有/回环/链路本地/保留域)
const isUnsafeHostname = (hostname: string): boolean => {
  const lower = hostname.toLowerCase();

  // info localhost 及其后缀
  if (lower === 'localhost') {
    return true;
  }
  for (const suffix of PRIVATE_HOST_SUFFIXES) {
    if (lower.endsWith(suffix)) {
      return true;
    }
  }

  // info 裸主机名(不含点)通常指向内网或本地
  if (!lower.includes('.')) {
    return true;
  }

  return false;
};

// info 校验 URL 字符串是否安全(防 SSRF,基础检查)
export const isUrlSafe = (targetUrl: string): boolean => {
  try {
    const urlObj = new URL(targetUrl);

    // info 仅允许 http/https
    if (!['http:', 'https:'].includes(urlObj.protocol)) {
      return false;
    }

    // info URL 长度限制
    if (targetUrl.length > 2048) {
      return false;
    }

    let hostname = urlObj.hostname.toLowerCase();

    // info 移除 IPv6 方括号
    if (hostname.startsWith('[') && hostname.endsWith(']')) {
      hostname = hostname.slice(1, -1);
    }

    // info 检查 unsafe 后缀和裸主机名
    if (isUnsafeHostname(hostname)) {
      return false;
    }

    // info IPv4 / IPv6 检查
    if (isIpAddress(hostname)) {
      if (isPrivateIPv4(hostname) || isPrivateIPv6(hostname)) {
        return false;
      }
    }

    return true;
  } catch {
    return false;
  }
};

// info 校验 URL 对应的实际 IP 是否安全(防 DNS rebinding)
export const isUrlIpSafe = async (targetUrl: string): Promise<boolean> => {
  // info 先做字符串校验
  if (!isUrlSafe(targetUrl)) {
    return false;
  }

  try {
    const urlObj = new URL(targetUrl);
    let hostname = urlObj.hostname.toLowerCase();
    if (hostname.startsWith('[') && hostname.endsWith(']')) {
      hostname = hostname.slice(1, -1);
    }

    // info 如果 hostname 已经是 IP,字符串校验已经完成
    if (isIpAddress(hostname)) {
      return true;
    }

    // info DNS 解析并校验所有 IP
    const ips = await resolveHostname(hostname);
    if (ips.length === 0) {
      // info 解析失败保守拒绝
      return false;
    }

    for (const ip of ips) {
      if (ip.includes(':')) {
        if (isPrivateIPv6(ip)) {
          return false;
        }
      } else if (isPrivateIPv4(ip)) {
        return false;
      }
    }

    return true;
  } catch {
    return false;
  }
};
