/**
 * 内存 ZIP 回读（仅存储方式）
 *
 * 口径：
 * - 只解析中央目录与本地文件头，条目按包内顺序返回；
 * - 仅支持 store（method 0），遇到压缩条目明确报错，避免静默产出错字节；
 * - 条目数、单条字节与总字节均有上限，防止损坏包触发超大分配。
 */

/** 中央目录签名 */
const CENTRAL_SIGNATURE = 0x02014b50;

/** 本地文件头签名 */
const LOCAL_SIGNATURE = 0x04034b50;

/** 目录尾签名 */
const EOCD_SIGNATURE = 0x06054b50;

/** 目录尾固定长度 */
const EOCD_MIN_BYTES = 22;

/** 目录尾扫描上限（含注释） */
const EOCD_SCAN_BYTES = 66_000;

/** 条目数上限 */
const MAX_ENTRIES = 4096;

/** 单条未压缩字节上限（64 MiB） */
const MAX_ENTRY_BYTES = 64 * 1024 * 1024;

/** 回读结果 */
export interface MemoryZip {
  /** 包内顺序的条目路径 */
  order: string[];
  /** 路径到内容的映射 */
  entries: Map<string, Buffer>;
}

/** 读取 16 位小端 */
function readUInt16(buffer: Buffer, offset: number): number {
  return buffer.readUInt16LE(offset);
}

/** 读取 32 位小端 */
function readUInt32(buffer: Buffer, offset: number): number {
  return buffer.readUInt32LE(offset);
}

/** 判定区间是否越界 */
function assertRange(buffer: Buffer, offset: number, length: number, label: string): void {
  if (offset < 0 || length < 0 || offset + length > buffer.length) {
    throw new Error(`ZIP ${label}越界：offset=${offset} length=${length}`);
  }
}

/** 查找目录尾位置 */
function findEocd(buffer: Buffer): number {
  const start = Math.max(0, buffer.length - EOCD_SCAN_BYTES);
  for (let offset = buffer.length - EOCD_MIN_BYTES; offset >= start; offset -= 1) {
    if (readUInt32(buffer, offset) === EOCD_SIGNATURE) {
      return offset;
    }
  }
  throw new Error('ZIP 缺少目录尾，无法回读');
}

/** 读取本地文件头中的数据偏移 */
function localDataOffset(buffer: Buffer, localOffset: number, compressionMethod: number): number {
  assertRange(buffer, localOffset, 30, '本地文件头');
  if (readUInt32(buffer, localOffset) !== LOCAL_SIGNATURE) {
    throw new Error(`ZIP 本地文件头签名非法：offset=${localOffset}`);
  }
  if (readUInt16(buffer, localOffset + 8) !== compressionMethod) {
    throw new Error('ZIP 本地文件头与中央目录的压缩方式不一致');
  }
  const nameLength = readUInt16(buffer, localOffset + 26);
  const extraLength = readUInt16(buffer, localOffset + 28);
  return localOffset + 30 + nameLength + extraLength;
}

/**
 * 回读存储方式 ZIP
 *
 * @param buffer ZIP 字节
 * @returns 条目顺序与内容
 */
export function readStoredZip(buffer: Buffer): MemoryZip {
  const eocd = findEocd(buffer);
  const entryCount = readUInt16(buffer, eocd + 10);
  const centralSize = readUInt32(buffer, eocd + 12);
  const centralOffset = readUInt32(buffer, eocd + 16);
  if (entryCount > MAX_ENTRIES) {
    throw new Error(`ZIP 条目数 ${entryCount} 超过上限 ${MAX_ENTRIES}`);
  }
  assertRange(buffer, centralOffset, centralSize, '中央目录');

  const order: string[] = [];
  const entries = new Map<string, Buffer>();
  let cursor = centralOffset;
  let totalBytes = 0;
  for (let index = 0; index < entryCount; index += 1) {
    assertRange(buffer, cursor, 46, '中央目录条目');
    if (readUInt32(buffer, cursor) !== CENTRAL_SIGNATURE) {
      throw new Error(`ZIP 中央目录条目签名非法：index=${index}`);
    }
    const compressionMethod = readUInt16(buffer, cursor + 10);
    if (compressionMethod !== 0) {
      throw new Error(`ZIP 条目使用压缩方式 ${compressionMethod}，仅支持 store`);
    }
    const uncompressedSize = readUInt32(buffer, cursor + 24);
    const nameLength = readUInt16(buffer, cursor + 28);
    const extraLength = readUInt16(buffer, cursor + 30);
    const commentLength = readUInt16(buffer, cursor + 32);
    const localOffset = readUInt32(buffer, cursor + 42);
    assertRange(buffer, cursor + 46, nameLength, '条目名');
    const path = buffer.subarray(cursor + 46, cursor + 46 + nameLength).toString('utf8');
    if (uncompressedSize > MAX_ENTRY_BYTES) {
      throw new Error(`ZIP 条目 ${path} 字节 ${uncompressedSize} 超过上限`);
    }
    totalBytes += uncompressedSize;
    if (totalBytes > MAX_ENTRY_BYTES * 4) {
      throw new Error('ZIP 解包总字节超过上限');
    }
    const dataOffset = localDataOffset(buffer, localOffset, compressionMethod);
    assertRange(buffer, dataOffset, uncompressedSize, `条目 ${path} 数据`);
    if (!entries.has(path)) {
      order.push(path);
    }
    entries.set(path, buffer.subarray(dataOffset, dataOffset + uncompressedSize));
    cursor += 46 + nameLength + extraLength + commentLength;
  }
  return { order, entries };
}
