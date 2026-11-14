import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

/** 私有或本地地址错误消息 */
const PRIVATE_ADDRESS_MESSAGE = '禁止访问私有或本地地址';

/**
 * 解析 IPv4 地址
 * @param address 地址文本
 * @returns 四段数字，非法时返回 undefined
 */
const parseIPv4 = (address: string): [number, number, number, number] | undefined => {
  const parts = address.split('.');
  if (parts.length !== 4) {
    return undefined;
  }
  const numbers: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) {
      return undefined;
    }
    const number = Number(part);
    if (number > 255) {
      return undefined;
    }
    numbers.push(number);
  }
  return numbers as [number, number, number, number];
};

/**
 * 判断 IPv4 是否属于私有或保留网段
 * @param address IPv4 地址
 * @returns 是否禁止访问
 */
const isPrivateIPv4 = (address: string): boolean => {
  const parsed = parseIPv4(address);
  if (!parsed) {
    return false;
  }
  const [a, b, c] = parsed;
  if (a === 0 || a === 10 || a === 127) {
    return true;
  }
  if (a === 100 && b >= 64 && b <= 127) {
    return true;
  }
  if (a === 169 && b === 254) {
    return true;
  }
  if (a === 172 && b >= 16 && b <= 31) {
    return true;
  }
  if (a === 192 && b === 168) {
    return true;
  }
  if (a === 192 && b === 0 && (c === 0 || c === 2)) {
    return true;
  }
  if (a === 198 && (b === 18 || b === 19)) {
    return true;
  }
  if (a === 198 && b === 51 && c === 100) {
    return true;
  }
  if (a === 203 && b === 0 && c === 113) {
    return true;
  }
  return a >= 224;
};

/**
 * 将 IPv4 映射 IPv6 后缀转换为 IPv4
 * @param suffix 冒号后的地址片段
 * @returns IPv4 或 undefined
 */
const mappedIPv4 = (suffix: string): string | undefined => {
  if (suffix.includes('.')) {
    return suffix;
  }
  const groups = suffix.split(':');
  if (groups.length !== 2) {
    return undefined;
  }
  const high = Number.parseInt(groups[0], 16);
  const low = Number.parseInt(groups[1], 16);
  if (!Number.isInteger(high) || !Number.isInteger(low)) {
    return undefined;
  }
  return `${high >> 8}.${high & 0xff}.${low >> 8}.${low & 0xff}`;
};

/**
 * 判断 IPv6 是否属于私有或保留网段
 * @param rawAddress IPv6 地址
 * @returns 是否禁止访问
 */
const isPrivateIPv6 = (rawAddress: string): boolean => {
  const address = rawAddress.toLowerCase().split('%')[0];
  if (address === '::' || address === '::1') {
    return true;
  }

  if (address.startsWith('::ffff:')) {
    const mapped = mappedIPv4(address.slice('::ffff:'.length));
    return mapped ? isPrivateIPv4(mapped) : false;
  }

  const head = Number.parseInt(address.split(':')[0] || '0', 16);
  if (!Number.isInteger(head)) {
    return false;
  }
  const first = head >> 8;
  const second = head & 0xff;
  if ((first & 0xfe) === 0xfc) {
    return true;
  }
  if (first === 0xfe && (second & 0xc0) === 0x80) {
    return true;
  }
  if (first === 0xff) {
    return true;
  }
  if (address.startsWith('2001:db8:')) {
    return true;
  }
  if (address.startsWith('64:ff9b:')) {
    return true;
  }
  return false;
};

/**
 * 判断地址是否为私有、本地或保留地址
 * @param address IP 地址
 * @returns 是否禁止访问
 */
export const isPrivateAddress = (address: string): boolean => {
  const version = isIP(address);
  if (version === 4) {
    return isPrivateIPv4(address);
  }
  if (version === 6) {
    return isPrivateIPv6(address);
  }
  return false;
};

/**
 * 校验 HTTP 地址可公开访问
 * @param raw 原始地址
 * @returns 解析后的地址
 */
export const assertPublicHttpUrl = async (raw: string): Promise<URL> => {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('HTTP 请求地址不合法');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('HTTP 请求仅支持 http/https');
  }
  if (url.username || url.password) {
    throw new Error('HTTP 请求地址不能包含凭据');
  }

  const hostname = url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (isIP(hostname)) {
    if (isPrivateAddress(hostname)) {
      throw new Error(PRIVATE_ADDRESS_MESSAGE);
    }
    return url;
  }

  const normalized = hostname.toLowerCase();
  if (
    normalized === 'localhost' ||
    normalized.endsWith('.localhost') ||
    normalized.endsWith('.local') ||
    normalized === 'metadata.google.internal'
  ) {
    throw new Error(PRIVATE_ADDRESS_MESSAGE);
  }

  let records: Array<{ address: string }>;
  try {
    records = await lookup(normalized, { all: true, verbatim: true });
  } catch {
    throw new Error('HTTP 请求地址无法解析');
  }
  if (records.length === 0) {
    throw new Error('HTTP 请求地址无法解析');
  }
  if (records.some((record) => isPrivateAddress(record.address))) {
    throw new Error(PRIVATE_ADDRESS_MESSAGE);
  }
  return url;
};
