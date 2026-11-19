/**
 * isoArchiveReader — ISO9660 / Joliet 索引与单成员读取。
 *
 * 只读取卷描述符与目录区，文件负载按区段惰性读取；
 * 目录深度、元数据总量、成员数与成员大小均设有上限。
 */

import { open, type FileHandle } from 'node:fs/promises';

import { readExact } from './archiveFileIO';

import { ARCHIVE_MAX_MEMBERS, ARCHIVE_MAX_MEMBER_BYTES } from './archiveReadCore';
import {
  ISO_DESCRIPTOR_START,
  ISO_SECTOR_SIZE,
  decodeIsoIdentifier,
  parseIsoRecord,
  parseIsoVolume,
  type IsoRecord,
} from './isoDirRecordCore';
import {
  mediaReadFailure,
  type ArchiveIsoExtent,
  type ArchiveMember,
  type MediaReadResult,
} from './mediaReadCoreTypes';

/** 目录最大深度 */
const ISO_MAX_DEPTH = 64;

/** 元数据读取总量上限 */
const ISO_MAX_METADATA_BYTES = 64 * 1024 * 1024;

/** ISO 索引结果 */
export interface IsoIndex {
  /** 已解析成员 */
  entries: ArchiveMember[];
  /** 是否因成员数上限截断 */
  truncated: boolean;
}

/** 目录遍历工作项 */
interface IsoWorkItem {
  /** 目录记录 */
  record: IsoRecord;
  /** 父路径 */
  parentPath: string;
  /** 深度 */
  depth: number;
}


/** 读取卷描述符，优先 Joliet 补充卷 */
async function readVolume(
  handle: FileHandle,
  archiveSize: number,
): Promise<{ root: IsoRecord; blockSize: number; joliet: boolean }> {
  let primary: { root: IsoRecord; blockSize: number } | null = null;
  let joliet: { root: IsoRecord; blockSize: number } | null = null;
  const maxSectors = Math.min(64, Math.floor((archiveSize - ISO_DESCRIPTOR_START) / ISO_SECTOR_SIZE));
  for (let index = 0; index < maxSectors; index += 1) {
    const sector = await readExact(handle, ISO_SECTOR_SIZE, ISO_DESCRIPTOR_START + index * ISO_SECTOR_SIZE);
    if (sector.toString('ascii', 1, 6) !== 'CD001') {
      continue;
    }
    if (sector[0] === 255) {
      break;
    }
    if (sector[0] === 1) {
      primary = parseIsoVolume(sector);
    }
    if (
      sector[0] === 2 &&
      sector[88] === 0x25 &&
      sector[89] === 0x2f &&
      [0x40, 0x43, 0x45].includes(sector[90])
    ) {
      joliet = parseIsoVolume(sector);
    }
  }
  const volume = joliet ?? primary;
  if (!volume) {
    throw new Error('ISO9660 primary volume descriptor not found');
  }
  return { ...volume, joliet: joliet !== null };
}

/** 读取目录区记录 */
async function readDirectoryRecords(
  handle: FileHandle,
  record: IsoRecord,
  blockSize: number,
  budget: { used: number },
): Promise<IsoRecord[]> {
  budget.used += record.size;
  if (budget.used > ISO_MAX_METADATA_BYTES) {
    throw new Error('ISO metadata exceeds the readable limit');
  }
  const start = (record.extent + record.extendedAttributeBlocks) * blockSize;
  const bytes = await readExact(handle, record.size, start);
  const records: IsoRecord[] = [];
  for (let offset = 0; offset < bytes.length; ) {
    const sectorRemaining = blockSize - (offset % blockSize);
    if (bytes[offset] === 0) {
      offset += sectorRemaining;
      continue;
    }
    const length = bytes[offset];
    if (length > sectorRemaining || length > bytes.length - offset) {
      throw new Error('directory record crosses a logical block');
    }
    records.push(parseIsoRecord(bytes, offset, length));
    offset += length;
  }
  return records;
}

/** 遍历目录树生成成员索引 */
async function collectEntries(
  handle: FileHandle,
  volume: { root: IsoRecord; blockSize: number; joliet: boolean },
): Promise<IsoIndex> {
  const entries: ArchiveMember[] = [];
  const budget = { used: 0 };
  const visited = new Set<string>();
  const queue: IsoWorkItem[] = [{ record: volume.root, parentPath: '', depth: 0 }];
  let truncated = false;
  while (queue.length > 0) {
    if (entries.length >= ARCHIVE_MAX_MEMBERS) {
      truncated = true;
      break;
    }
    const current = queue.shift() as IsoWorkItem;
    if (current.depth > ISO_MAX_DEPTH) {
      throw new Error('ISO directory hierarchy is too deep');
    }
    const key = `${current.record.extent}:${current.record.size}`;
    if (visited.has(key)) {
      continue;
    }
    visited.add(key);
    const records = await readDirectoryRecords(handle, current.record, volume.blockSize, budget);
    for (const record of records) {
      if (record.identifier.length === 1 && (record.identifier[0] === 0 || record.identifier[0] === 1)) {
        continue;
      }
      const name = decodeIsoIdentifier(record.identifier, volume.joliet);
      if (!name) {
        continue;
      }
      const pathName = current.parentPath ? `${current.parentPath}/${name}` : name;
      if ((record.flags & 0x02) !== 0) {
        entries.push({ name: pathName, size: 0, compressedSize: 0, isDirectory: true });
        queue.push({ record, parentPath: pathName, depth: current.depth + 1 });
        continue;
      }
      if (record.size > ARCHIVE_MAX_MEMBER_BYTES) {
        throw new Error(`member '${pathName}' exceeds the readable size limit`);
      }
      const extent: ArchiveIsoExtent = {
        start: (record.extent + record.extendedAttributeBlocks) * volume.blockSize,
        size: record.size,
        fileUnitSize: record.fileUnitSize,
        interleaveGapSize: record.interleaveGapSize,
      };
      entries.push({
        name: pathName,
        size: record.size,
        compressedSize: record.size,
        isDirectory: false,
        locator: { isoExtents: [extent] },
      });
    }
  }
  return { entries, truncated };
}

/** 读取 ISO 成员索引 */
export async function readIsoIndex(input: {
  filePath: string;
  archiveSize: number;
}): Promise<MediaReadResult<IsoIndex>> {
  let handle: FileHandle | null = null;
  try {
    if (input.archiveSize < ISO_DESCRIPTOR_START + ISO_SECTOR_SIZE) {
      return mediaReadFailure('parse_failed', 'ISO 镜像过小，缺少卷描述符');
    }
    handle = await open(input.filePath, 'r');
    const volume = await readVolume(handle, input.archiveSize);
    return { ok: true, value: await collectEntries(handle, volume) };
  } catch (error) {
    return mediaReadFailure(
      'parse_failed',
      `读取 iso 索引失败: ${error instanceof Error ? error.message : String(error)}`,
    );
  } finally {
    await handle?.close().catch(() => undefined);
  }
}

/** 读取 ISO 单成员内容 */
export async function readIsoMember(input: {
  filePath: string;
  entry: ArchiveMember;
  maxBytes: number;
}): Promise<MediaReadResult<Buffer>> {
  if (input.entry.size > input.maxBytes) {
    return mediaReadFailure(
      'member_too_large',
      `成员 ${input.entry.name} 大小 ${input.entry.size} 字节，超过上限 ${input.maxBytes} 字节`,
    );
  }
  const extents = input.entry.locator?.isoExtents;
  if (!extents || extents.length === 0) {
    return mediaReadFailure('parse_failed', `成员 ${input.entry.name} 缺少读取区段`);
  }
  let handle: FileHandle | null = null;
  try {
    handle = await open(input.filePath, 'r');
    const output = Buffer.alloc(input.entry.size);
    let written = 0;
    for (const extent of extents) {
      const unitBytes = extent.fileUnitSize * ISO_SECTOR_SIZE;
      const gapBytes = extent.interleaveGapSize * ISO_SECTOR_SIZE;
      let remaining = extent.size;
      let position = extent.start;
      while (remaining > 0) {
        const length = unitBytes === 0 ? remaining : Math.min(unitBytes, remaining);
        const chunk = await readExact(handle, length, position);
        chunk.copy(output, written);
        written += length;
        remaining -= length;
        position += length + (unitBytes === 0 ? 0 : gapBytes);
      }
    }
    if (written !== input.entry.size) {
      return mediaReadFailure('parse_failed', `成员 ${input.entry.name} 读取长度不一致`);
    }
    return { ok: true, value: output };
  } catch (error) {
    return mediaReadFailure(
      'read_failed',
      `读取 iso 成员失败: ${error instanceof Error ? error.message : String(error)}`,
    );
  } finally {
    await handle?.close().catch(() => undefined);
  }
}


