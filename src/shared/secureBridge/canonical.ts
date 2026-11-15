// 远程扩展安全桥的规范字节编码与基础密码学原语
// 浏览器与 Node 均可加载，不依赖任何宿主专有模块

import { hkdf } from '@noble/hashes/hkdf.js';
import { hmac } from '@noble/hashes/hmac.js';
import { sha256 as nobleSha256 } from '@noble/hashes/sha2.js';
import { utf8ToBytes } from '@noble/hashes/utils.js';

/** 协议字节不合法时抛出，调用方应将其视为对端违规 */
export class ProtocolViolationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProtocolViolationError';
  }
}

/** 拼接任意数量的字节数组 */
export function concat(...arrays: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const item of arrays) {
    total += item.length;
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const item of arrays) {
    out.set(item, offset);
    offset += item.length;
  }
  return out;
}

/** 校验字符串仅含 ASCII 字符 */
export function assertAscii(value: string, field: string): void {
  for (let i = 0; i < value.length; i += 1) {
    if (value.charCodeAt(i) > 0x7f) {
      throw new ProtocolViolationError(`${field} must be ASCII-only`);
    }
  }
}

/** 将无符号整数编码为 4 字节大端序 */
export function u32be(value: number): Uint8Array {
  if (!Number.isInteger(value) || value < 0 || value >= 2 ** 32) {
    throw new ProtocolViolationError('u32be input must be within uint32 range');
  }
  const view = new DataView(new ArrayBuffer(4));
  view.setUint32(0, value, false);
  return new Uint8Array(view.buffer);
}

/** 将无符号整数编码为 8 字节大端序 */
export function u64be(value: number | bigint): Uint8Array {
  let normalized: bigint;
  if (typeof value === 'bigint') {
    normalized = value;
  } else if (Number.isSafeInteger(value) && value >= 0) {
    normalized = BigInt(value);
  } else {
    throw new ProtocolViolationError('u64be input must be within uint64 range');
  }
  if (normalized < 0n || normalized >= 2n ** 64n) {
    throw new ProtocolViolationError('u64be input must be within uint64 range');
  }
  const view = new DataView(new ArrayBuffer(8));
  view.setBigUint64(0, normalized, false);
  return new Uint8Array(view.buffer);
}

/** 将字节串编码为“4 字节大端长度 + 原始字节” */
export function enc(value: Uint8Array | string): Uint8Array {
  const bytes = typeof value === 'string' ? encodeAscii(value) : value;
  if (bytes.length >= 2 ** 32) {
    throw new ProtocolViolationError('enc payload exceeds uint32 length');
  }
  return concat(u32be(bytes.length), bytes);
}

/** 把已校验的 ASCII 字符串编码为字节 */
function encodeAscii(value: string): Uint8Array {
  assertAscii(value, 'enc(string)');
  return utf8ToBytes(value);
}

/** 将大端字节串解释为无符号整数 */
export function os2ip(bytes: Uint8Array): bigint {
  let value = 0n;
  for (const byte of bytes) {
    value = (value << 8n) | BigInt(byte);
  }
  return value;
}

const BASE64URL_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

const BASE64URL_VALUES = new Map<string, number>(
  Array.from(BASE64URL_ALPHABET, (symbol, index) => [symbol, index]),
);

/** 编码为无填充 base64url */
export function toBase64Url(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const chunk = (b0 << 16) | (b1 << 8) | b2;
    out += BASE64URL_ALPHABET[(chunk >> 18) & 0x3f];
    out += BASE64URL_ALPHABET[(chunk >> 12) & 0x3f];
    if (i + 1 < bytes.length) out += BASE64URL_ALPHABET[(chunk >> 6) & 0x3f];
    if (i + 2 < bytes.length) out += BASE64URL_ALPHABET[chunk & 0x3f];
  }
  return out;
}

/** 解码无填充 base64url，拒绝填充符、越界字符与非规范尾位 */
export function fromBase64Url(text: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) {
    throw new ProtocolViolationError('base64url contains invalid characters');
  }
  if (text.length % 4 === 1) {
    throw new ProtocolViolationError('base64url has invalid length');
  }
  const out: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const symbol of text) {
    const value = BASE64URL_VALUES.get(symbol);
    if (value === undefined) {
      throw new ProtocolViolationError('base64url contains invalid characters');
    }
    buffer = (buffer << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((buffer >> bits) & 0xff);
    }
  }
  const decoded = new Uint8Array(out);
  if (toBase64Url(decoded) !== text) {
    throw new ProtocolViolationError('base64url has non-canonical trailing bits');
  }
  return decoded;
}

/** 使用宿主 CSPRNG 生成指定长度的随机字节 */
export function randomBytes(length: number): Uint8Array {
  if (!Number.isInteger(length) || length < 0) {
    throw new ProtocolViolationError('randomBytes length must be non-negative');
  }
  const source = globalThis.crypto;
  if (!source || typeof source.getRandomValues !== 'function') {
    throw new ProtocolViolationError('CSPRNG is unavailable');
  }
  const out = new Uint8Array(length);
  for (let offset = 0; offset < length; offset += 65536) {
    source.getRandomValues(out.subarray(offset, Math.min(length, offset + 65536)));
  }
  return out;
}

/** 计算 SHA-256 摘要 */
export function sha256(bytes: Uint8Array): Uint8Array {
  return nobleSha256(bytes);
}

/** 计算 HMAC-SHA-256 */
export function hmacSha256(key: Uint8Array, data: Uint8Array): Uint8Array {
  return hmac(nobleSha256, key, data);
}

/** 计算 HKDF-SHA-256，固定输出 32 字节 */
export function hkdf32(
  ikm: Uint8Array,
  salt: Uint8Array,
  info: Uint8Array,
): Uint8Array {
  return hkdf(nobleSha256, ikm, salt, info, 32);
}
