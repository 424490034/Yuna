import { lookup as dnsLookupCb, type LookupAddress } from 'node:dns';
import { lookup as dnsLookup } from 'node:dns/promises';

/** SSRF 阻止错误类 */
export class SsrFBlockedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SsrFBlockedError';
  }
}

/** DNS 查找函数类型 */
export type LookupFn = typeof dnsLookup;

/** SSRF 策略配置 */
export type SsrFPolicy = {
  /** 是否允许私有网络地址 */
  allowPrivateNetwork?: boolean;
  /** 允许的主机名列表 */
  allowedHostnames?: string[];
  /** 主机名白名单模式 */
  hostnameAllowlist?: string[];
};

/** 被阻止的主机名集合 */
const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata.google.internal',
]);

/** 规范化主机名 */
function normalizeHostname(hostname: string): string {
  const normalized = hostname.trim().toLowerCase().replace(/\.$/, '');
  if (normalized.startsWith('[') && normalized.endsWith(']')) {
    return normalized.slice(1, -1);
  }
  return normalized;
}

/** 规范化主机名集合 */
function normalizeHostnameSet(values?: string[]): Set<string> {
  if (!values || values.length === 0) {
    return new Set<string>();
  }
  return new Set(values.map((value) => normalizeHostname(value)).filter(Boolean));
}

/** 规范化主机名白名单 */
function normalizeHostnameAllowlist(values?: string[]): string[] {
  if (!values || values.length === 0) {
    return [];
  }
  return Array.from(
    new Set(
      values
        .map((value) => normalizeHostname(value))
        .filter((value) => value !== '*' && value !== '*.' && value.length > 0),
    ),
  );
}

/** 检查主机名是否匹配允许模式 */
function isHostnameAllowedByPattern(hostname: string, pattern: string): boolean {
  if (pattern.startsWith('*.')) {
    const suffix = pattern.slice(2);
    if (!suffix || hostname === suffix) {
      return false;
    }
    return hostname.endsWith(`.${suffix}`);
  }
  return hostname === pattern;
}

/** 检查主机名是否匹配白名单 */
function matchesHostnameAllowlist(hostname: string, allowlist: string[]): boolean {
  if (allowlist.length === 0) {
    return true;
  }
  return allowlist.some((pattern) => isHostnameAllowedByPattern(hostname, pattern));
}

/** 严格解析 IPv4 八位组 */
function parseStrictIpv4Octet(part: string): number | null {
  if (!/^[0-9]+$/.test(part)) {
    return null;
  }
  const value = Number.parseInt(part, 10);
  if (Number.isNaN(value) || value < 0 || value > 255) {
    return null;
  }
  if (part !== String(value)) {
    return null;
  }
  return value;
}

/** 解析 IPv4 地址 */
function parseIpv4(address: string): number[] | null {
  const parts = address.split('.');
  if (parts.length !== 4) {
    return null;
  }
  for (const part of parts) {
    if (parseStrictIpv4Octet(part) === null) {
      return null;
    }
  }
  return parts.map((part) => Number.parseInt(part, 10));
}

/** 分类 IPv4 地址部分 */
function classifyIpv4Part(part: string): 'decimal' | 'hex' | 'invalid-hex' | 'non-numeric' {
  if (/^0x[0-9a-f]+$/i.test(part)) {
    return 'hex';
  }
  if (/^0x/i.test(part)) {
    return 'invalid-hex';
  }
  if (/^[0-9]+$/.test(part)) {
    return 'decimal';
  }
  return 'non-numeric';
}

/** 检查是否为不支持的旧式 IPv4 字面量 */
function isUnsupportedLegacyIpv4Literal(address: string): boolean {
  const parts = address.split('.');
  if (parts.length === 0 || parts.length > 4) {
    return false;
  }
  if (parts.some((part) => part.length === 0)) {
    return true;
  }

  const partKinds = parts.map(classifyIpv4Part);
  if (partKinds.some((kind) => kind === 'non-numeric')) {
    return false;
  }
  if (partKinds.some((kind) => kind === 'invalid-hex')) {
    return true;
  }

  if (parts.length !== 4) {
    return true;
  }
  for (const part of parts) {
    if (/^0x/i.test(part)) {
      return true;
    }
    const value = Number.parseInt(part, 10);
    if (Number.isNaN(value) || value > 255 || part !== String(value)) {
      return true;
    }
  }
  return false;
}

/** 移除 IPv6 区域 ID */
function stripIpv6ZoneId(address: string): string {
  const index = address.indexOf('%');
  return index >= 0 ? address.slice(0, index) : address;
}

/** 解析 IPv6 十六进制组 */
function parseIpv6Hextets(address: string): number[] | null {
  let input = stripIpv6ZoneId(address.trim().toLowerCase());
  if (!input) {
    return null;
  }

  // 处理 IPv4 嵌入的 IPv6 地址，如 ::ffff:127.0.0.1
  if (input.includes('.')) {
    const lastColon = input.lastIndexOf(':');
    if (lastColon < 0) {
      return null;
    }
    const ipv4 = parseIpv4(input.slice(lastColon + 1));
    if (!ipv4) {
      return null;
    }
    const high = (ipv4[0] << 8) + ipv4[1];
    const low = (ipv4[2] << 8) + ipv4[3];
    input = `${input.slice(0, lastColon)}:${high.toString(16)}:${low.toString(16)}`;
  }

  const doubleColonParts = input.split('::');
  if (doubleColonParts.length > 2) {
    return null;
  }

  const headParts =
    doubleColonParts[0]?.length > 0 ? doubleColonParts[0].split(':').filter(Boolean) : [];
  const tailParts =
    doubleColonParts.length === 2 && doubleColonParts[1]?.length > 0
      ? doubleColonParts[1].split(':').filter(Boolean)
      : [];

  const missingParts = 8 - headParts.length - tailParts.length;
  if (missingParts < 0) {
    return null;
  }

  const fullParts =
    doubleColonParts.length === 1
      ? input.split(':')
      : [...headParts, ...Array.from({ length: missingParts }, () => '0'), ...tailParts];

  if (fullParts.length !== 8) {
    return null;
  }

  const hextets: number[] = [];
  for (const part of fullParts) {
    if (!part) {
      return null;
    }
    const value = Number.parseInt(part, 16);
    if (Number.isNaN(value) || value < 0 || value > 0xffff) {
      return null;
    }
    hextets.push(value);
  }
  return hextets;
}

/** 从十六进制组解码 IPv4 地址 */
function decodeIpv4FromHextets(high: number, low: number): number[] {
  return [(high >>> 8) & 0xff, high & 0xff, (low >>> 8) & 0xff, low & 0xff];
}

/** 嵌入 IPv4 规则类型 */
type EmbeddedIpv4Rule = {
  matches: (hextets: number[]) => boolean;
  extract: (hextets: number[]) => [high: number, low: number];
};

/** 嵌入 IPv4 规则列表 */
const EMBEDDED_IPV4_RULES: EmbeddedIpv4Rule[] = [
  {
    // IPv4 映射地址: ::ffff:a.b.c.d 和 IPv4 兼容地址 ::a.b.c.d
    matches: (hextets) =>
      hextets[0] === 0 &&
      hextets[1] === 0 &&
      hextets[2] === 0 &&
      hextets[3] === 0 &&
      hextets[4] === 0 &&
      (hextets[5] === 0xffff || hextets[5] === 0),
    extract: (hextets) => [hextets[6], hextets[7]],
  },
  {
    // NAT64 众所周知前缀: 64:ff9b::/96
    matches: (hextets) =>
      hextets[0] === 0x0064 &&
      hextets[1] === 0xff9b &&
      hextets[2] === 0 &&
      hextets[3] === 0 &&
      hextets[4] === 0 &&
      hextets[5] === 0,
    extract: (hextets) => [hextets[6], hextets[7]],
  },
  {
    // NAT64 本地使用前缀: 64:ff9b:1::/48
    matches: (hextets) =>
      hextets[0] === 0x0064 &&
      hextets[1] === 0xff9b &&
      hextets[2] === 0x0001 &&
      hextets[3] === 0 &&
      hextets[4] === 0 &&
      hextets[5] === 0,
    extract: (hextets) => [hextets[6], hextets[7]],
  },
  {
    // 6to4 前缀: 2002::/16
    matches: (hextets) => hextets[0] === 0x2002,
    extract: (hextets) => [hextets[1], hextets[2]],
  },
  {
    // Teredo 前缀: 2001:0000::/32
    matches: (hextets) => hextets[0] === 0x2001 && hextets[1] === 0x0000,
    extract: (hextets) => [hextets[6] ^ 0xffff, hextets[7] ^ 0xffff],
  },
  {
    // ISATAP IID 格式: 000000ug00000000:5efe:w.x.y.z
    matches: (hextets) => (hextets[4] & 0xfcff) === 0 && hextets[5] === 0x5efe,
    extract: (hextets) => [hextets[6], hextets[7]],
  },
];

/** 从嵌入的 IPv6 地址中提取 IPv4 地址 */
function extractIpv4FromEmbeddedIpv6(hextets: number[]): number[] | null {
  for (const rule of EMBEDDED_IPV4_RULES) {
    if (!rule.matches(hextets)) {
      continue;
    }
    const [high, low] = rule.extract(hextets);
    return decodeIpv4FromHextets(high, low);
  }
  return null;
}

/** IPv4 CIDR 类型 */
type Ipv4Cidr = {
  base: readonly [number, number, number, number];
  prefixLength: number;
};

/** 将 IPv4 地址转换为无符号整数 */
function ipv4ToUint(parts: readonly number[]): number {
  const [a, b, c, d] = parts;
  return (((a << 24) >>> 0) | (b << 16) | (c << 8) | d) >>> 0;
}

/** 从 CIDR 计算 IPv4 地址范围 */
function ipv4RangeFromCidr(cidr: Ipv4Cidr): readonly [start: number, end: number] {
  const base = ipv4ToUint(cidr.base);
  const hostBits = 32 - cidr.prefixLength;
  const mask = cidr.prefixLength === 0 ? 0 : (0xffffffff << hostBits) >>> 0;
  const start = (base & mask) >>> 0;
  const end = (start | (~mask >>> 0)) >>> 0;
  return [start, end];
}

/** 被阻止的 IPv4 特殊用途 CIDR 列表 */
const BLOCKED_IPV4_SPECIAL_USE_CIDRS: readonly Ipv4Cidr[] = [
  { base: [0, 0, 0, 0], prefixLength: 8 },
  { base: [10, 0, 0, 0], prefixLength: 8 },
  { base: [100, 64, 0, 0], prefixLength: 10 },
  { base: [127, 0, 0, 0], prefixLength: 8 },
  { base: [169, 254, 0, 0], prefixLength: 16 },
  { base: [172, 16, 0, 0], prefixLength: 12 },
  { base: [192, 0, 0, 0], prefixLength: 24 },
  { base: [192, 0, 2, 0], prefixLength: 24 },
  { base: [192, 88, 99, 0], prefixLength: 24 },
  { base: [192, 168, 0, 0], prefixLength: 16 },
  { base: [198, 18, 0, 0], prefixLength: 15 },
  { base: [198, 51, 100, 0], prefixLength: 24 },
  { base: [203, 0, 113, 0], prefixLength: 24 },
  { base: [224, 0, 0, 0], prefixLength: 4 },
  { base: [240, 0, 0, 0], prefixLength: 4 },
];

/** 被阻止的 IPv4 特殊用途地址范围 */
const BLOCKED_IPV4_SPECIAL_USE_RANGES = BLOCKED_IPV4_SPECIAL_USE_CIDRS.map(ipv4RangeFromCidr);

/** 检查是否为被阻止的 IPv4 特殊用途地址 */
function isBlockedIpv4SpecialUse(parts: number[]): boolean {
  if (parts.length !== 4) {
    return false;
  }
  const value = ipv4ToUint(parts);
  for (const [start, end] of BLOCKED_IPV4_SPECIAL_USE_RANGES) {
    if (value >= start && value <= end) {
      return true;
    }
  }
  return false;
}

/** 检查是否为私有 IP 地址（内网/本地/特殊用途地址） */
export function isPrivateIpAddress(address: string): boolean {
  let normalized = address.trim().toLowerCase();
  if (normalized.startsWith('[') && normalized.endsWith(']')) {
    normalized = normalized.slice(1, -1);
  }
  if (!normalized) {
    return false;
  }

  // 处理 IPv6 地址
  if (normalized.includes(':')) {
    const hextets = parseIpv6Hextets(normalized);
    if (!hextets) {
      // 安全关键的解析失败应该拒绝
      return true;
    }

    // 检查未指定地址 :: 和回环地址 ::1
    const isUnspecified =
      hextets[0] === 0 &&
      hextets[1] === 0 &&
      hextets[2] === 0 &&
      hextets[3] === 0 &&
      hextets[4] === 0 &&
      hextets[5] === 0 &&
      hextets[6] === 0 &&
      hextets[7] === 0;
    const isLoopback =
      hextets[0] === 0 &&
      hextets[1] === 0 &&
      hextets[2] === 0 &&
      hextets[3] === 0 &&
      hextets[4] === 0 &&
      hextets[5] === 0 &&
      hextets[6] === 0 &&
      hextets[7] === 1;
    if (isUnspecified || isLoopback) {
      return true;
    }

    // 检查嵌入的 IPv4 地址
    const embeddedIpv4 = extractIpv4FromEmbeddedIpv6(hextets);
    if (embeddedIpv4) {
      return isBlockedIpv4SpecialUse(embeddedIpv4);
    }

    // IPv6 私有/内部地址范围
    const first = hextets[0];
    // 链路本地地址: fe80::/10
    if ((first & 0xffc0) === 0xfe80) {
      return true;
    }
    // 站点本地地址（已废弃，但仍为内部）: fec0::/10
    if ((first & 0xffc0) === 0xfec0) {
      return true;
    }
    // 唯一本地地址: fc00::/7
    if ((first & 0xfe00) === 0xfc00) {
      return true;
    }
    return false;
  }

  // 处理 IPv4 地址
  const ipv4 = parseIpv4(normalized);
  if (ipv4) {
    return isBlockedIpv4SpecialUse(ipv4);
  }
  // 拒绝非规范的 IPv4 字面量形式（八进制/十六进制/短格式/打包格式）
  if (isUnsupportedLegacyIpv4Literal(normalized)) {
    return true;
  }
  return false;
}

/** 检查是否为被阻止的主机名 */
export function isBlockedHostname(hostname: string): boolean {
  const normalized = normalizeHostname(hostname);
  if (!normalized) {
    return false;
  }
  return isBlockedHostnameNormalized(normalized);
}

/** 检查规范化后的主机名是否被阻止 */
function isBlockedHostnameNormalized(normalized: string): boolean {
  if (BLOCKED_HOSTNAMES.has(normalized)) {
    return true;
  }
  return (
    normalized.endsWith('.localhost') ||
    normalized.endsWith('.local') ||
    normalized.endsWith('.internal')
  );
}

/** 检查是否为被阻止的主机名或 IP 地址 */
export function isBlockedHostnameOrIp(hostname: string): boolean {
  const normalized = normalizeHostname(hostname);
  if (!normalized) {
    return false;
  }
  return isBlockedHostnameNormalized(normalized) || isPrivateIpAddress(normalized);
}

/** DNS 查找回调类型 */
type LookupCallback = (
  err: NodeJS.ErrnoException | null,
  address: string | LookupAddress[],
  family?: number,
) => void;

/** 创建固定 DNS 查找函数 */
export function createPinnedLookup(params: {
  hostname: string;
  addresses: string[];
  fallback?: typeof dnsLookupCb;
}): typeof dnsLookupCb {
  const normalizedHost = normalizeHostname(params.hostname);
  const fallback = params.fallback ?? dnsLookupCb;
  const fallbackLookup = fallback as unknown as (
    hostname: string,
    callback: LookupCallback,
  ) => void;
  const fallbackWithOptions = fallback as unknown as (
    hostname: string,
    options: unknown,
    callback: LookupCallback,
  ) => void;
  const records = params.addresses.map((address) => ({
    address,
    family: address.includes(':') ? 6 : 4,
  }));
  let index = 0;

  return ((host: string, options?: unknown, callback?: unknown) => {
    const cb: LookupCallback =
      typeof options === 'function' ? (options as LookupCallback) : (callback as LookupCallback);
    if (!cb) {
      return;
    }
    const normalized = normalizeHostname(host);
    if (!normalized || normalized !== normalizedHost) {
      if (typeof options === 'function' || options === undefined) {
        return fallbackLookup(host, cb);
      }
      return fallbackWithOptions(host, options, cb);
    }

    const opts =
      typeof options === 'object' && options !== null
        ? (options as { all?: boolean; family?: number })
        : {};
    const requestedFamily =
      typeof options === 'number' ? options : typeof opts.family === 'number' ? opts.family : 0;
    const candidates =
      requestedFamily === 4 || requestedFamily === 6
        ? records.filter((entry) => entry.family === requestedFamily)
        : records;
    const usable = candidates.length > 0 ? candidates : records;
    if (opts.all) {
      cb(null, usable as LookupAddress[]);
      return;
    }
    const chosen = usable[index % usable.length];
    index += 1;
    cb(null, chosen.address, chosen.family);
  }) as typeof dnsLookupCb;
}

/** 固定主机名解析结果 */
export type PinnedHostname = {
  hostname: string;
  addresses: string[];
  lookup: typeof dnsLookupCb;
};

/** 使用策略解析并固定主机名 */
export async function resolvePinnedHostnameWithPolicy(
  hostname: string,
  params: { lookupFn?: LookupFn; policy?: SsrFPolicy } = {},
): Promise<PinnedHostname> {
  const normalized = normalizeHostname(hostname);
  if (!normalized) {
    throw new Error('Invalid hostname');
  }

  const allowPrivateNetwork = Boolean(params.policy?.allowPrivateNetwork);
  const allowedHostnames = normalizeHostnameSet(params.policy?.allowedHostnames);
  const hostnameAllowlist = normalizeHostnameAllowlist(params.policy?.hostnameAllowlist);
  const isExplicitAllowed = allowedHostnames.has(normalized);

  if (!matchesHostnameAllowlist(normalized, hostnameAllowlist)) {
    throw new SsrFBlockedError(`Blocked hostname (not in allowlist): ${hostname}`);
  }

  if (!allowPrivateNetwork && !isExplicitAllowed && isBlockedHostnameOrIp(normalized)) {
    throw new SsrFBlockedError('Blocked hostname or private/internal/special-use IP address');
  }

  const lookupFn = params.lookupFn ?? dnsLookup;
  const results = await lookupFn(normalized, { all: true });
  if (results.length === 0) {
    throw new Error(`Unable to resolve hostname: ${hostname}`);
  }

  if (!allowPrivateNetwork && !isExplicitAllowed) {
    for (const entry of results) {
      if (isPrivateIpAddress(entry.address)) {
        throw new SsrFBlockedError('Blocked: resolves to private/internal/special-use IP address');
      }
    }
  }

  const addresses = Array.from(new Set(results.map((entry) => entry.address)));
  if (addresses.length === 0) {
    throw new Error(`Unable to resolve hostname: ${hostname}`);
  }

  return {
    hostname: normalized,
    addresses,
    lookup: createPinnedLookup({ hostname: normalized, addresses }),
  };
}

/** 解析并固定主机名 */
export async function resolvePinnedHostname(
  hostname: string,
  lookupFn: LookupFn = dnsLookup,
): Promise<PinnedHostname> {
  return await resolvePinnedHostnameWithPolicy(hostname, { lookupFn });
}

/** 验证主机名为公开地址 */
export async function assertPublicHostname(
  hostname: string,
  lookupFn: LookupFn = dnsLookup,
): Promise<void> {
  await resolvePinnedHostname(hostname, lookupFn);
}

/** 检查 URL 是否安全（不指向私有地址） */
export function isUrlSafe(url: string): boolean {
  try {
    const parsed = new URL(url);
    const hostname = parsed.hostname;
    // 检查是否为被阻止的主机名或 IP
    if (isBlockedHostnameOrIp(hostname)) {
      return false;
    }
    return true;
  } catch {
    // URL 解析失败，视为不安全
    return false;
  }
}

/** 验证 URL 安全性，不安全则抛出错误 */
export function assertUrlSafe(url: string): void {
  if (!isUrlSafe(url)) {
    throw new SsrFBlockedError(`Blocked URL: ${url}`);
  }
}

/** 异步验证 URL 安全性（包含 DNS 解析） */
export async function assertUrlSafeAsync(
  url: string,
  lookupFn: LookupFn = dnsLookup,
): Promise<void> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new SsrFBlockedError(`Invalid URL: ${url}`);
  }
  await assertPublicHostname(parsed.hostname, lookupFn);
}
