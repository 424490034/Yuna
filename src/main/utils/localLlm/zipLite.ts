/**
 * 极简 zip 读取：只解析中央目录并解出需要的条目（stored / deflate），不落地写盘。
 */
import zlib from 'node:zlib';

// 条目信息
export interface ZipEntry {
  name: string;
  // 压缩方式：0 = 原样，8 = deflate
  method: number;
  // 压缩后大小
  compressed: number;
  // 解压后大小（档案声明）
  size: number;
  // 局部头偏移
  offset: number;
}

// 最多允许的条目数
export const MAX_ZIP_ENTRIES = 10_000;

const dv = (data: Uint8Array): DataView =>
  new DataView(data.buffer, data.byteOffset, data.byteLength);

// 从尾部找 EOCD（End of Central Directory）
function findEocd(data: Uint8Array): number {
  const view = dv(data);
  const min = Math.max(0, data.length - 66560);
  for (let i = data.length - 22; i >= min; i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) return i;
  }
  return -1;
}

// 解析中央目录条目
export function listZipEntries(data: Uint8Array): Map<string, ZipEntry> {
  const out = new Map<string, ZipEntry>();
  const eocd = findEocd(data);
  if (eocd < 0) throw new Error('This file is not a readable zip archive.');
  const view = dv(data);
  const count = view.getUint16(eocd + 10, true);
  let ptr = view.getUint32(eocd + 16, true);
  if (count > MAX_ZIP_ENTRIES) {
    throw new Error(`This archive lists more than ${MAX_ZIP_ENTRIES} parts.`);
  }
  const decoder = new TextDecoder('utf-8', { fatal: false });
  for (let i = 0; i < count; i += 1) {
    if (ptr + 46 > data.length || view.getUint32(ptr, true) !== 0x02014b50) break;
    const method = view.getUint16(ptr + 10, true);
    const compressed = view.getUint32(ptr + 20, true);
    const size = view.getUint32(ptr + 24, true);
    const offset = view.getUint32(ptr + 42, true);
    const nameLen = view.getUint16(ptr + 28, true);
    const extraLen = view.getUint16(ptr + 30, true);
    const commentLen = view.getUint16(ptr + 32, true);
    const name = decoder.decode(data.subarray(ptr + 46, ptr + 46 + nameLen));
    if (!out.has(name)) {
      out.set(name, { name, method, compressed, size, offset });
    }
    ptr += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

// 解出一个条目的字节；不存在或方式不支持返回 null
export function readZipEntry(data: Uint8Array, entries: Map<string, ZipEntry>, name: string): Uint8Array | null {
  const entry = entries.get(name);
  if (!entry) return null;
  const view = dv(data);
  // 校验局部头并跳过变长字段
  if (entry.offset + 30 > data.length || view.getUint32(entry.offset, true) !== 0x04034b50) return null;
  const nameLen = view.getUint16(entry.offset + 26, true);
  const extraLen = view.getUint16(entry.offset + 28, true);
  const start = entry.offset + 30 + nameLen + extraLen;
  const end = start + entry.compressed;
  if (end > data.length) return null;
  const raw = data.subarray(start, end);
  if (entry.method === 0) return raw;
  if (entry.method === 8) {
    try {
      const inflated = zlib.inflateRawSync(raw);
      return new Uint8Array(inflated.buffer, inflated.byteOffset, inflated.byteLength);
    } catch {
      return null;
    }
  }
  return null;
}

// zip 魔数（PK\x03\x04；空档案的 PK\x05\x06 也算）
export function hasZipMagic(data: Uint8Array): boolean {
  if (data.length < 4) return false;
  const head = data[0] === 0x50 && data[1] === 0x4b;
  return head && ((data[2] === 0x03 && data[3] === 0x04) || (data[2] === 0x05 && data[3] === 0x06));
}
