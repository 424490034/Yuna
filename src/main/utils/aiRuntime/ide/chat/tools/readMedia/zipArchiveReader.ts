/**
 * zipArchiveReader — 纯 Node 的 zip 中央目录索引与单成员读取
 * 仅读取中央目录和选中的单个成员，不解压落盘；
 * 通过声明大小与解压输出上限双重防护 zip 炸弹。
 */

import { open, type FileHandle } from 'node:fs/promises';
import { inflateRawSync } from 'node:zlib';

import {
  ARCHIVE_MAX_COMPRESSED_MEMBER_BYTES,
  ARCHIVE_MAX_MEMBERS,
  ARCHIVE_MAX_MEMBER_BYTES,
} from './archiveReadCore';
import {
  mediaReadFailure,
  type ArchiveMember,
  type MediaReadResult,
} from './mediaReadCoreTypes';

/** zip 中央目录条目（附本地头偏移） */
export interface ZipEntry extends ArchiveMember {
  /** 本地文件头偏移 */
  localHeaderOffset: number;
}

/** zip 索引结果 */
export interface ZipIndex {
  /** 已解析成员 */
  entries: ZipEntry[];
  /** 是否因成员数上限截断 */
  truncated: boolean;
}

/** 中央目录签名 */
const CENTRAL_DIR_SIGNATURE = 0x02014b50;

/** 本地文件头签名 */
const LOCAL_HEADER_SIGNATURE = 0x04034b50;

/** 中央目录读取字节上限 */
const MAX_CENTRAL_DIR_BYTES = 64 * 1024 * 1024;

/** EOCD 扫描尾窗（最大注释 64KB 加固定头） */
const EOCD_TAIL_BYTES = 66_000;

/** 按位置精确读取指定长度（处理短读） */
async function readExact(handle: FileHandle, length: number, position: number): Promise<Buffer> {
  const buffer = Buffer.alloc(length);
  let offset = 0;
  while (offset < length) {
    const { bytesRead } = await handle.read(buffer, offset, length - offset, position + offset);
    if (bytesRead <= 0) {
      throw new Error(`unexpected EOF at offset ${position + offset}`);
    }
    offset += bytesRead;
  }
  return buffer;
}

/** 在尾窗中反向查找 EOCD 签名 */
function findEndOfCentralDirectory(tail: Buffer): number {
  for (let index = tail.length - 22; index >= 0; index -= 1) {
    if (tail.readUInt32LE(index) === 0x06054b50) {
      return index;
    }
  }
  return -1;
}

/** 解析中央目录为成员索引 */
function parseCentralDirectory(
  central: Buffer,
  expectedCount: number,
): MediaReadResult<ZipIndex> {
  const entries: ZipEntry[] = [];
  let position = 0;
  while (
    position + 46 <= central.length &&
    entries.length < ARCHIVE_MAX_MEMBERS &&
    central.readUInt32LE(position) === CENTRAL_DIR_SIGNATURE
  ) {
    const flags = central.readUInt16LE(position + 8);
    const method = central.readUInt16LE(position + 10);
    const compressedSize = central.readUInt32LE(position + 20);
    const size = central.readUInt32LE(position + 24);
    const nameLength = central.readUInt16LE(position + 28);
    const extraLength = central.readUInt16LE(position + 30);
    const commentLength = central.readUInt16LE(position + 32);
    const localHeaderOffset = central.readUInt32LE(position + 42);
    const nameStart = position + 46;
    if (nameStart + nameLength > central.length) {
      break;
    }
    // ZIP64 占位值超出当前单文件读取边界，明确报不支持
    if (
      size === 0xffffffff ||
      compressedSize === 0xffffffff ||
      localHeaderOffset === 0xffffffff
    ) {
      return mediaReadFailure('unsupported_format', '暂不支持 ZIP64 成员，请使用外部工具解压后读取');
    }
    const name = central.subarray(nameStart, nameStart + nameLength).toString('utf8');
    entries.push({
      name,
      size,
      compressedSize,
      isDirectory: name.endsWith('/'),
      encrypted: (flags & 0x1) !== 0,
      compressionMethod: method,
      localHeaderOffset,
      locator: { zipLocalHeaderOffset: localHeaderOffset },
    });
    position = nameStart + nameLength + extraLength + commentLength;
  }
  const truncated = entries.length >= ARCHIVE_MAX_MEMBERS && entries.length < expectedCount;
  return { ok: true, value: { entries, truncated } };
}

/** 读取 zip 成员索引（仅加载中央目录） */
export async function readZipIndex(
  input: { filePath: string; archiveSize: number },
): Promise<MediaReadResult<ZipIndex>> {
  let handle: FileHandle | null = null;
  try {
    handle = await open(input.filePath, 'r');
    const tailLength = Math.min(input.archiveSize, EOCD_TAIL_BYTES);
    const tail = await readExact(handle, tailLength, input.archiveSize - tailLength);
    const eocd = findEndOfCentralDirectory(tail);
    if (eocd < 0 || eocd + 22 > tail.length) {
      return mediaReadFailure('unsupported_format', '无法定位 zip 中央目录（文件损坏或不是 zip）');
    }
    const expectedCount = tail.readUInt16LE(eocd + 10);
    const centralSize = tail.readUInt32LE(eocd + 12);
    const centralOffset = tail.readUInt32LE(eocd + 16);
    if (expectedCount === 0xffff || centralSize === 0xffffffff || centralOffset === 0xffffffff) {
      return mediaReadFailure('unsupported_format', '暂不支持 ZIP64 归档，请使用外部工具解压后读取');
    }
    if (centralSize > MAX_CENTRAL_DIR_BYTES) {
      return mediaReadFailure('parse_failed', `zip 中央目录过大（${centralSize} 字节）`);
    }
    if (centralOffset + centralSize > input.archiveSize) {
      return mediaReadFailure('unsupported_format', 'zip 中央目录越界（文件损坏）');
    }
    const central = await readExact(handle, centralSize, centralOffset);
    return parseCentralDirectory(central, expectedCount);
  } catch (error) {
    return mediaReadFailure(
      'parse_failed',
      `读取 zip 索引失败: ${error instanceof Error ? error.message : String(error)}`,
    );
  } finally {
    await handle?.close().catch(() => undefined);
  }
}

/** 读取 zip 单成员内容（不落盘） */
export async function readZipMember(input: {
  filePath: string;
  archiveSize: number;
  entry: ZipEntry;
  maxBytes?: number;
}): Promise<MediaReadResult<Buffer>> {
  const maxBytes = input.maxBytes ?? ARCHIVE_MAX_MEMBER_BYTES;
  if (input.entry.encrypted) {
    return mediaReadFailure('unsupported_format', '加密 zip 成员无法读取，请先解密后重试');
  }
  if (input.entry.size > maxBytes) {
    return mediaReadFailure(
      'member_too_large',
      `成员 ${input.entry.name} 解压后 ${input.entry.size} 字节，超过上限 ${maxBytes} 字节`,
    );
  }
  if (input.entry.compressedSize > ARCHIVE_MAX_COMPRESSED_MEMBER_BYTES) {
    return mediaReadFailure(
      'member_too_large',
      `成员 ${input.entry.name} 压缩后 ${input.entry.compressedSize} 字节，超过读取上限 ${ARCHIVE_MAX_COMPRESSED_MEMBER_BYTES} 字节`,
    );
  }
  const method = input.entry.compressionMethod ?? 0;
  if (method !== 0 && method !== 8) {
    return mediaReadFailure('unsupported_format', `不支持的 zip 压缩方法: ${method}`);
  }
  let handle: FileHandle | null = null;
  try {
    handle = await open(input.filePath, 'r');
    const local = await readExact(handle, 30, input.entry.localHeaderOffset);
    if (local.readUInt32LE(0) !== LOCAL_HEADER_SIGNATURE) {
      return mediaReadFailure('parse_failed', `成员 ${input.entry.name} 本地头损坏`);
    }
    const nameLength = local.readUInt16LE(26);
    const extraLength = local.readUInt16LE(28);
    const dataStart = input.entry.localHeaderOffset + 30 + nameLength + extraLength;
    if (dataStart + input.entry.compressedSize > input.archiveSize) {
      return mediaReadFailure('parse_failed', `成员 ${input.entry.name} 数据越界`);
    }
    const compressed = await readExact(handle, input.entry.compressedSize, dataStart);
    if (method === 0) {
      return compressed.length > maxBytes
        ? mediaReadFailure('member_too_large', `成员 ${input.entry.name} 超过上限 ${maxBytes} 字节`)
        : { ok: true, value: compressed };
    }
    try {
      const output = inflateRawSync(compressed, { maxOutputLength: maxBytes });
      return { ok: true, value: output };
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'ERR_BUFFER_TOO_LARGE') {
        return mediaReadFailure(
          'member_too_large',
          `成员 ${input.entry.name} 解压后超过上限 ${maxBytes} 字节`,
        );
      }
      return mediaReadFailure(
        'parse_failed',
        `解压成员 ${input.entry.name} 失败: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  } catch (error) {
    return mediaReadFailure(
      'read_failed',
      `读取 zip 成员失败: ${error instanceof Error ? error.message : String(error)}`,
    );
  } finally {
    await handle?.close().catch(() => undefined);
  }
}
