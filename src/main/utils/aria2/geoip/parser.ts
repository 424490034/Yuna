import type { GeoIpDatabase, GeoIpParseResult, GeoIpRange } from './types';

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
export const parseGeoIpDatabase = (text: string): GeoIpParseResult => {
  const ranges: GeoIpRange[] = [];
  let skipped = 0;
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  lines.forEach((line) => {
    if (!line.trim() || line.trim().startsWith('#')) {
      return;
    }
    const parsed = parseGeoIpLine(line);
    if (parsed) {
      ranges.push(parsed);
    } else {
      skipped += 1;
    }
  });

  ranges.sort((left, right) => left.start - right.start);
  return { ranges, count: ranges.length, skipped };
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
): string => {
  const target = ipv4ToNumber(ip);
  if (target === null || ranges.length === 0) {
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
    if (ranges.length === 0) {
      return null;
    }
    return {
      ranges,
      version: parsed.version,
      source: String(parsed.source ?? ''),
      generatedAt: Number(parsed.generatedAt) || 0,
    };
  } catch {
    return null;
  }
};
