// info SSRF 防护:校验模型提供的 URL,拦截内网/元数据/非 http(s) 地址
// info 使用 ipaddr.js 做工业级 IP 解析,覆盖 IPv4-mapped IPv6、各类数字形态

import ipaddr from 'ipaddr.js';
import { lookup } from 'node:dns/promises';
import { aiLogger } from '../../../../logger';

// info 内网/本地访问拒绝错误(供上层按类型识别,避免字符串匹配控制流)
export class PrivateNetworkError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PrivateNetworkError';
  }
}

// info SSRF 校验选项
export interface SsrfGuardOptions {
  // info 是否放行内网/本地地址(默认 false;用于访问本机开发服务器等场景,存在 SSRF 风险)
  allowPrivateNetwork?: boolean;
}

// info 判断解析出的 IP 是否为内网/保留/元数据地址
function isPrivateIp(ip: string): boolean {
  let parsed: ipaddr.IPv4 | ipaddr.IPv6;
  try {
    parsed = ipaddr.parse(ip);
  } catch {
    // info 无法解析视为可疑,拒绝
    return true;
  }

  // info IPv4-mapped IPv6 归一为 IPv4 再判断
  if (parsed.kind() === 'ipv6') {
    const v6 = parsed as ipaddr.IPv6;
    if (v6.isIPv4MappedAddress()) {
      const v4 = v6.toIPv4Address();
      return v4.range() !== 'unicast';
    }
    // info IPv6 取 range,非 unicast 即内网/保留
    return v6.range() !== 'unicast';
  }

  // info IPv4:range 含 private/loopback/linkLocal 等
  return (parsed as ipaddr.IPv4).range() !== 'unicast';
}

// info 去除 IPv6 字面量的方括号(WHATWG URL 的 hostname 对 IPv6 含括号)
function stripBrackets(hostname: string): string {
  return hostname.replace(/^\[|\]$/g, '');
}

// info 判断主机名是否为本地域名
function isLocalHostname(hostname: string): boolean {
  return hostname === 'localhost' || hostname.endsWith('.localhost');
}

// info 字面量校验:协议、凭据、本地域名、IP 字面量(防 DNS rebinding 前的第一道)
export function validateUrlLiteral(rawUrl: string, options?: SsrfGuardOptions): URL {
  const allowPrivate = options?.allowPrivateNetwork ?? false;
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`无效的 URL: ${rawUrl}`);
  }

  // info 仅允许 http/https
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`不允许的协议 ${parsed.protocol},仅支持 http/https`);
  }

  // info 禁止携带凭据
  if (parsed.username || parsed.password) {
    throw new Error('URL 不允许携带凭据信息');
  }

  const hostname = stripBrackets(parsed.hostname);

  // info 拦截本地主机名(放行开关打开时跳过)
  if (!allowPrivate && isLocalHostname(hostname)) {
    throw new PrivateNetworkError(`禁止访问本地地址: ${hostname}`);
  }

  // info 若 hostname 是 IP 字面量,立即校验是否内网(放行开关打开时跳过)
  if (!allowPrivate && ipaddr.isValid(hostname)) {
    if (isPrivateIp(hostname)) {
      throw new PrivateNetworkError(`禁止访问内网/保留地址: ${hostname}`);
    }
  }

  return parsed;
}

// info 解析 hostname 的实际 IP 并校验(防 DNS rebinding)
// info 返回解析到的首个非内网 IP,供 fetch 时 lookup 钉住使用
export async function resolveAndValidateHost(
  hostname: string,
  options?: SsrfGuardOptions,
): Promise<string> {
  const allowPrivate = options?.allowPrivateNetwork ?? false;
  const host = stripBrackets(hostname);

  // info IP 字面量直接校验(放行开关打开时跳过)
  if (ipaddr.isValid(host)) {
    if (!allowPrivate && isPrivateIp(host)) {
      throw new PrivateNetworkError(`禁止访问内网/保留地址: ${host}`);
    }
    return host;
  }

  // info 域名解析 DNS
  try {
    const records = await lookup(host, { all: true });
    if (records.length === 0) {
      throw new Error(`域名解析无结果: ${host}`);
    }
    // info 校验全部解析记录,任一解析到内网即拒绝(放行开关打开时跳过)
    if (!allowPrivate) {
      for (const record of records) {
        if (isPrivateIp(record.address)) {
          throw new PrivateNetworkError(`域名 ${host} 解析到内网地址: ${record.address}`);
        }
      }
    }
    // info 返回首个解析记录,由调用方 lookup 钉住使用
    return records[0].address;
  } catch (err) {
    // info 内网拒绝按原样抛出(供上层识别),其余包装为解析失败
    if (err instanceof PrivateNetworkError) {
      throw err;
    }
    const message = err instanceof Error ? err.message : String(err);
    aiLogger.warn(`[Builtin:Fetch] 域名解析失败 ${host}: ${message}`);
    throw new Error(`域名解析失败: ${message}`);
  }
}
