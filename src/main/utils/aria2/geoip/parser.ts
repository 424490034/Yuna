import type {
  GeoIpDatabase,
  GeoIpDownloadResult,
  GeoIpParseResult,
  GeoIpRange,
  GeoIpV6Range,
} from './types';

/** 国家代码格式 */
const COUNTRY_CODE_PATTERN = /^[A-Z]{2}$/;

/**
 * IPv4 转数值
 * @param ip IPv4 地址
 * @returns 数值，非法时返回 null
 */
export const ipv4ToNumber = (ip: string): number | null => {
  const parts = ip.trim().split('.');
  if (parts.length !== 4) {
    return null;
  }
  let value = 0;
  for (const part of parts) {
    const octet = Number(part);
    if (!Number.isInteger(octet) || octet < 0 || octet > 255) {
      return null;
    }
    value = value * 256 + octet;
  }
  return value;
};

/**
 * 数值转 IPv4
 * @param value 数值
 * @returns IPv4 地址
 */
export const numberToIpv4 = (value: number): string =>
  [value >>> 24, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff].join(
    '.',
  );

/** 将 IPv6 地址转换为 32 位十六进制 */
export const ipv6ToHex = (input: string): string | null => {
  let ip = input.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (ip.includes('%')) {
    ip = ip.split('%')[0];
  }
  if (!ip.includes(':')) {
    return null;
  }
  const lastColon = ip.lastIndexOf(':');
  const tail = ip.slice(lastColon + 1);
  if (tail.includes('.')) {
    const value = ipv4ToNumber(tail);
    if (value === null) {
      return null;
    }
    const high = ((value >>> 16) & 0xffff).toString(16).padStart(4, '0');
    const low = (value & 0xffff).toString(16).padStart(4, '0');
    ip = `${ip.slice(0, lastColon + 1)}${high}:${low}`;
  }
  const parts = ip.split('::');
  if (parts.length > 2) {
    return null;
  }
  const splitGroups = (value: string): string[] =>
    value.length > 0 ? value.split(':') : [];
  const head = splitGroups(parts[0]);
  const tailGroups = parts.length === 2 ? splitGroups(parts[1]) : [];
  const groups =
    parts.length === 2
      ? [
          ...head,
          ...Array.from(
            { length: 8 - head.length - tailGroups.length },
            () => '0',
          ),
          ...tailGroups,
        ]
      : head;
  if (
    groups.length !== 8 ||
    groups.some((group) => !/^[0-9a-f]{1,4}$/.test(group))
  ) {
    return null;
  }
  return groups.map((group) => group.padStart(4, '0')).join('');
};

/** 将 IPv6 前缀转换为 32 位十六进制区间 */
export const cidrToRange6 = (cidr: string): GeoIpV6Range | null => {
  const [ip, prefixText] = cidr.trim().split('/');
  if (prefixText === undefined) {
    return null;
  }
  const hex = ipv6ToHex(ip);
  const prefix = Number(prefixText);
  if (
    !hex ||
    !Number.isInteger(prefix) ||
    prefix < 0 ||
    prefix > 128
  ) {
    return null;
  }
  const hostBits = BigInt(128 - prefix);
  const base = BigInt(`0x${hex}`);
  const hostMask = (1n << hostBits) - 1n;
  const mask = ((1n << 128n) - 1n) ^ hostMask;
  const start = base & mask;
  return {
    start: start.toString(16).padStart(32, '0'),
    end: (start | hostMask).toString(16).padStart(32, '0'),
    countryCode: '',
  };
};

/**
 * CIDR 转 IP 区间
 * @param cidr CIDR 表达式
 * @returns 区间，非法时返回 null
 */
export const cidrToRange = (cidr: string): GeoIpRange | null => {
  const [ip, prefixText] = cidr.trim().split('/');
  if (prefixText === undefined) {
    return null;
  }
  const base = ipv4ToNumber(ip);
  const prefix = Number(prefixText);
  if (base === null || !Number.isInteger(prefix) || prefix < 0 || prefix > 32) {
    return null;
  }
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  const start = (base & mask) >>> 0;
  const end = (start | (~mask >>> 0)) >>> 0;
  return { start, end, countryCode: '' };
};

/** 保留 IPv4 区间 */
const RESERVED_IPV4_RANGES = [
  '0.0.0.0/8',
  '10.0.0.0/8',
  '100.64.0.0/10',
  '127.0.0.0/8',
  '169.254.0.0/16',
  '172.16.0.0/12',
  '192.0.0.0/24',
  '192.0.2.0/24',
  '192.168.0.0/16',
  '198.18.0.0/15',
  '198.51.100.0/24',
  '203.0.113.0/24',
  '224.0.0.0/4',
  '240.0.0.0/4',
]
  .map(cidrToRange)
  .filter((range): range is GeoIpRange => range !== null);

/**
 * 判断 IPv4 是否为私有或保留地址
 * @param value IPv4 数值
 * @returns 是否为私有或保留地址
 */
const isPrivateOrReservedIpv4 = (value: number): boolean =>
  RESERVED_IPV4_RANGES.some(
    (range) => value >= range.start && value <= range.end,
  );

/**
 * 判断 IPv6 十六进制是否为私有或保留地址
 * @param hex 32 位十六进制
 * @returns 是否为私有或保留地址
 */
const isPrivateOrReservedIpv6 = (hex: string): boolean => {
  if (
    hex === '0'.repeat(32) ||
    hex === `${'0'.repeat(31)}1`
  ) {
    return true;
  }
  const first = hex.slice(0, 2);
  if (first === 'fc' || first === 'fd' || first === 'ff') {
    return true;
  }
  const firstThree = hex.slice(0, 3);
  return (
    firstThree === 'fe8' ||
    firstThree === 'fe9' ||
    firstThree === 'fea' ||
    firstThree === 'feb'
  );
};

/**
 * 判断地址是否为私有或保留地址
 * @param ip IP 地址
 * @returns 是否为私有或保留地址
 */
export const isPrivateOrReservedIp = (ip: string): boolean => {
  const v6 = ipv6ToHex(ip);
  if (v6) {
    if (v6.startsWith('00000000000000000000ffff')) {
      return isPrivateOrReservedIpv4(
        Number.parseInt(v6.slice(24), 16),
      );
    }
    return isPrivateOrReservedIpv6(v6);
  }
  const v4 = ipv4ToNumber(ip);
  return v4 !== null && isPrivateOrReservedIpv4(v4);
};

/**
 * 拆分 CSV 行（支持引号包裹）
 * @param line 行文本
 * @returns 字段列表
 */
const splitFields = (line: string): string[] => {
  const fields: string[] = [];
  let current = '';
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (char === '"') {
      quoted = !quoted;
      continue;
    }
    if (!quoted && (char === ',' || char === ';' || char === '\t')) {
      fields.push(current.trim());
      current = '';
      continue;
    }
    current += char;
  }
  fields.push(current.trim());
  return fields;
};

/**
 * 规范化国家代码
 * @param value 原始值
 * @returns 国家代码，非法时返回空字符串
 */
const normalizeCountryCode = (value: string): string => {
  const code = value.trim().toUpperCase();
  return COUNTRY_CODE_PATTERN.test(code) ? code : '';
};

/**
 * 解析单行
 * @param line 行文本
 * @returns IP 区间，非法时返回 null
 */
export const parseGeoIpLine = (line: string): GeoIpRange | null => {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('//')) {
    return null;
  }
  const fields = splitFields(trimmed).filter((field) => field.length > 0);
  if (fields.length < 2) {
    return null;
  }

  // 格式一：start,end,country[,name]
  if (fields.length >= 3) {
    const countryCode = normalizeCountryCode(fields[2]);
    if (countryCode) {
      const start = ipv4ToNumber(fields[0]);
      const end = ipv4ToNumber(fields[1]);
      if (start !== null && end !== null && start <= end) {
        return { start, end, countryCode };
      }
    }
  }

  // 格式二：cidr,country
  const range = cidrToRange(fields[0]);
  const fallbackCode = normalizeCountryCode(fields[1]);
  if (range && fallbackCode) {
    return { ...range, countryCode: fallbackCode };
  }
  return null;
};

/**
 * 解析 CSV/文本数据库
 * @param text 原始文本
 * @returns 解析结果
 */
export const parseGeoIpLine6 = (line: string): GeoIpV6Range | null => {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('//')) {
    return null;
  }
  const fields = splitFields(trimmed).filter((field) => field.length > 0);
  if (fields.length < 2) {
    return null;
  }

  // 格式一：start,end,country[,name]
  if (fields.length >= 3) {
    const countryCode = normalizeCountryCode(fields[2]);
    if (countryCode) {
      const start = ipv6ToHex(fields[0]);
      const end = ipv6ToHex(fields[1]);
      if (start && end && start <= end) {
        return { start, end, countryCode };
      }
    }
  }

  // 格式二：cidr,country
  const range = cidrToRange6(fields[0]);
  const fallbackCode = normalizeCountryCode(fields[1]);
  if (range && fallbackCode) {
    return { ...range, countryCode: fallbackCode };
  }
  return null;
};

/**
 * 排序 IP 区间
 * @param ranges IPv4 区间
 * @param ranges6 IPv6 区间
 * @returns 排序后的区间
 */
const sortRanges = (
  ranges: GeoIpRange[],
  ranges6: GeoIpV6Range[],
): { ranges: GeoIpRange[]; ranges6: GeoIpV6Range[] } => {
  ranges.sort((left, right) => left.start - right.start);
  ranges6.sort((left, right) => left.start.localeCompare(right.start));
  return { ranges, ranges6 };
};

export const parseGeoIpDatabase = (text: string): GeoIpParseResult => {
  const ranges: GeoIpRange[] = [];
  const ranges6: GeoIpV6Range[] = [];
  let skipped = 0;
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  lines.forEach((line) => {
    if (!line.trim() || line.trim().startsWith('#')) {
      return;
    }
    const parsed = parseGeoIpLine(line);
    if (parsed) {
      ranges.push(parsed);
      return;
    }
    const parsed6 = parseGeoIpLine6(line);
    if (parsed6) {
      ranges6.push(parsed6);
    } else {
      skipped += 1;
    }
  });

  sortRanges(ranges, ranges6);
  return {
    ranges,
    ranges6,
    count: ranges.length + ranges6.length,
    skipped,
  };
};

/**
 * 合并下载结果并构建本地数据库
 * @param downloads 下载结果
 * @param source 数据来源
 * @param generatedAt 写入时间
 * @returns 数据库，无有效条目时返回 null
 */
export const buildGeoIpDatabaseFromDownloads = (
  downloads: GeoIpDownloadResult[],
  source: string,
  generatedAt: number,
): GeoIpDatabase | null => {
  const ranges: GeoIpRange[] = [];
  const ranges6: GeoIpV6Range[] = [];
  const mmdb: string[] = [];
  let format: GeoIpDatabase['format'] | undefined;
  let databaseType: string | undefined;
  let buildEpoch: number | undefined;
  let ipVersion: GeoIpDatabase['ipVersion'];
  for (const item of downloads) {
    if (item.database) {
      ranges.push(...item.database.ranges);
      ranges6.push(...(item.database.ranges6 ?? []));
      mmdb.push(...(item.database.mmdb ?? []));
      format = item.database.format ?? format;
      databaseType = item.database.databaseType ?? databaseType;
      buildEpoch = item.database.buildEpoch ?? buildEpoch;
      ipVersion = item.database.ipVersion ?? ipVersion;
      continue;
    }
    if (item.text) {
      const parsed = parseGeoIpDatabase(item.text);
      ranges.push(...parsed.ranges);
      ranges6.push(...parsed.ranges6);
      format = format ?? 'csv';
    }
  }
  if (ranges.length === 0 && ranges6.length === 0 && mmdb.length === 0) {
    return null;
  }
  sortRanges(ranges, ranges6);
  const database: GeoIpDatabase = {
    ranges,
    ranges6,
    version: Array.from(
      new Set(downloads.map((item) => item.version)),
    ).join('+'),
    source,
    generatedAt,
    format: format ?? 'csv',
  };
  if (mmdb.length > 0) {
    database.mmdb = mmdb;
  }
  if (databaseType) {
    database.databaseType = databaseType;
  }
  if (buildEpoch !== undefined) {
    database.buildEpoch = buildEpoch;
  }
  if (ipVersion) {
    database.ipVersion = ipVersion;
  }
  return database;
};

/**
 * 查询 IP 所属国家
 * @param ranges 排序后的区间
 * @param ip IPv4 地址
 * @returns 国家代码，未命中返回空字符串
 */
export const lookupCountryCode = (
  ranges: GeoIpRange[],
  ip: string,
  ranges6: GeoIpV6Range[] = [],
): string => {
  const v6 = ipv6ToHex(ip);
  if (v6) {
    // IPv4-mapped IPv6 优先按 IPv4 段查询
    if (v6.startsWith('00000000000000000000ffff')) {
      return lookupCountryCode(
        ranges,
        numberToIpv4(Number.parseInt(v6.slice(24), 16)),
        ranges6,
      );
    }
    if (isPrivateOrReservedIpv6(v6)) {
      return '';
    }
    return lookupV6CountryCode(ranges6, v6);
  }
  const target = ipv4ToNumber(ip);
  if (target === null || isPrivateOrReservedIpv4(target)) {
    return '';
  }
  const found = lookupV4CountryCode(ranges, target);
  if (found || ranges6.length === 0) {
    return found;
  }
  const hex = target.toString(16).padStart(32, '0');
  const zeroExtended = lookupV6CountryCode(ranges6, hex);
  if (zeroExtended) {
    return zeroExtended;
  }
  return lookupV6CountryCode(
    ranges6,
    `00000000000000000000ffff${hex.slice(24)}`,
  );
};

/**
 * 查询 IPv4 国家代码
 * @param ranges 已排序 IPv4 区间
 * @param target IPv4 数值
 * @returns 国家代码，未命中返回空字符串
 */
const lookupV4CountryCode = (
  ranges: GeoIpRange[],
  target: number,
): string => {
  let low = 0;
  let high = ranges.length - 1;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    const range = ranges[middle];
    if (target < range.start) {
      high = middle - 1;
    } else if (target > range.end) {
      low = middle + 1;
    } else {
      return range.countryCode;
    }
  }
  return '';
};

/** 查询 IPv6 国家代码 */
const lookupV6CountryCode = (
  ranges: GeoIpV6Range[],
  target: string,
): string => {
  if (ranges.length === 0) {
    return '';
  }
  let low = 0;
  let high = ranges.length - 1;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    const range = ranges[middle];
    if (target < range.start) {
      high = middle - 1;
    } else if (target > range.end) {
      low = middle + 1;
    } else {
      return range.countryCode;
    }
  }
  return '';
};

/**
 * 序列化数据库
 * @param database 数据库
 * @returns JSON 文本
 */
export const serializeGeoIpDatabase = (database: GeoIpDatabase): string =>
  JSON.stringify(database);

/**
 * 反序列化数据库
 * @param text JSON 文本
 * @returns 数据库，非法时返回 null
 */
export const deserializeGeoIpDatabase = (
  text: string,
): GeoIpDatabase | null => {
  try {
    const parsed = JSON.parse(text) as GeoIpDatabase;
    if (!Array.isArray(parsed.ranges) || typeof parsed.version !== 'string') {
      return null;
    }
    const ranges = parsed.ranges.filter(
      (range) =>
        typeof range?.start === 'number' &&
        typeof range?.end === 'number' &&
        typeof range?.countryCode === 'string' &&
        COUNTRY_CODE_PATTERN.test(range.countryCode),
    );
    const ranges6 = Array.isArray(parsed.ranges6)
      ? parsed.ranges6.filter(
          (range) =>
            /^[0-9a-f]{32}$/.test(range?.start ?? '') &&
            /^[0-9a-f]{32}$/.test(range?.end ?? '') &&
            range.start <= range.end &&
            COUNTRY_CODE_PATTERN.test(range?.countryCode ?? ''),
        )
      : [];
    const mmdb = Array.isArray(parsed.mmdb)
      ? parsed.mmdb.filter(
          (item): item is string =>
            typeof item === 'string' &&
            item.length > 0 &&
            item.length <= 64 * 1024 * 1024,
        )
      : [];
    if (ranges.length === 0 && ranges6.length === 0 && mmdb.length === 0) {
      return null;
    }
    const database: GeoIpDatabase = {
      ranges,
      ranges6,
      version: parsed.version,
      source: String(parsed.source ?? ''),
      generatedAt: Number(parsed.generatedAt) || 0,
    };
    if (parsed.format === 'csv' || parsed.format === 'mmdb') {
      database.format = parsed.format;
    }
    if (mmdb.length > 0) {
      database.mmdb = mmdb;
    }
    if (typeof parsed.databaseType === 'string' && parsed.databaseType) {
      database.databaseType = parsed.databaseType.slice(0, 128);
    }
    const buildEpoch = Number(parsed.buildEpoch);
    if (Number.isSafeInteger(buildEpoch) && buildEpoch > 0) {
      database.buildEpoch = buildEpoch;
    }
    if (parsed.ipVersion === 4 || parsed.ipVersion === 6) {
      database.ipVersion = parsed.ipVersion;
    }
    return database;
  } catch {
    return null;
  }
};
