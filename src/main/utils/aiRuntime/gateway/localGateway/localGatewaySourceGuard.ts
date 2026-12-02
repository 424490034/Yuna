// info 本地模型网关局域网来源守卫：允许回环与私有网段来源，并校验 Host 为本机网卡地址

import os from 'os';

import {
  isLoopbackAddress,
  readRemoteAddress,
} from '../middleware/sourceGuard';

// info 回环主机名集合（与全局网关口径一致）
const LOOPBACK_HOSTNAMES = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

// info 枚举本机可用 IPv4 地址（回环恒在首位）
export function listLocalIPv4Hosts(): string[] {
  // info 有序集合：回环优先，局域网网卡按系统返回顺序追加
  const hosts = new Set<string>(['127.0.0.1']);
  // info 系统网卡表（键为网卡名，值为地址条目）
  const interfaces = os.networkInterfaces();
  for (const entries of Object.values(interfaces)) {
    for (const entry of entries ?? []) {
      // info family 在不同 Node 版本存在字符串/数字两种形态，统一转字符串
      const family = String(entry.family);
      if ((family === 'IPv4' || family === '4') && !entry.internal) {
        hosts.add(entry.address);
      }
    }
  }
  return [...hosts];
}

// info 判断地址是否为私有 IPv4（10/8、172.16/12、192.168/16、169.254/16）
export function isPrivateIPv4(address: string): boolean {
  // info 兼容 IPv4 映射的 IPv6 写法
  const normalized = address.startsWith('::ffff:') ? address.slice(7) : address;
  // info 仅处理点分十进制，其余形态直接判定非私有
  const parts = normalized.split('.').map((part) => Number(part));
  if (
    parts.length !== 4 ||
    parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)
  ) {
    return false;
  }
  const [first, second] = parts;
  if (first === 10) return true;
  if (first === 172 && second >= 16 && second <= 31) return true;
  if (first === 192 && second === 168) return true;
  if (first === 169 && second === 254) return true;
  return false;
}

// info 判断来源是否为回环或私有网段
export function isLoopbackOrPrivateAddress(address: string | undefined): boolean {
  if (!address) return true;
  return isLoopbackAddress(address) || isPrivateIPv4(address);
}

// info 提取 Host 头中的主机名（去掉端口与 IPv6 方括号）
function readHostname(host: string): string {
  return (
    host.startsWith('[')
      ? host.slice(0, host.indexOf(']') + 1)
      : (host.split(':')[0] ?? '')
  ).toLowerCase();
}

// info 局域网来源筛查：私有网段来源 + 本机网卡 Host
export function screenLanRequestSource(
  request: Request,
  localHosts: string[] = listLocalIPv4Hosts(),
): string | undefined {
  // info 非回环且非私有网段的来源一律拒绝
  const remote = readRemoteAddress(request);
  if (!isLoopbackOrPrivateAddress(remote)) {
    return 'Forbidden: this gateway only accepts loopback or LAN clients';
  }

  // info 缺失 Host 视为进程内调用，放行
  const host = request.headers.get('host') ?? undefined;
  if (!host) return undefined;

  // info 回环主机名放行
  const hostname = readHostname(host);
  if (LOOPBACK_HOSTNAMES.has(hostname)) return undefined;

  // info Host 必须是本机网卡地址之一，阻断 DNS rebinding
  const allowed = new Set(localHosts.map((item) => item.toLowerCase()));
  if (allowed.has(hostname)) return undefined;

  return 'Forbidden: unexpected Host header';
}
