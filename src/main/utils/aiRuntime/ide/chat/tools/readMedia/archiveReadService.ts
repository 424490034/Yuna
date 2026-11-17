/**
 * archiveReadService — zip/tar/asar/iso 归档读取服务层。
 *
 * 负责文件校验、索引缓存与成员选择；解析细节由各格式读取器承担，
 * 失败统一转为可读错误，不向调用方抛出。
 */

import { stat } from 'node:fs/promises';
import type { Stats } from 'node:fs';

import { archiveIndexCache, type ArchiveCacheIdentity, type ArchiveIndexSnapshot } from './archiveIndexCache';
import {
  ARCHIVE_MAX_ARCHIVE_BYTES,
  ARCHIVE_MAX_COMPRESSED_MEMBER_BYTES,
  ARCHIVE_MAX_MEMBER_BYTES,
  selectArchiveMember,
} from './archiveReadCore';
import { readAsarIndex, readAsarMember } from './asarArchiveReader';
import { readIsoIndex, readIsoMember } from './isoArchiveReader';
import {
  mediaReadFailure,
  type ArchiveFormat,
  type ArchiveMember,
  type MediaReadResult,
} from './mediaReadCoreTypes';
import { readTarIndex, readTarMember } from './tarArchiveReader';
import { readZipIndex, readZipMember, type ZipEntry } from './zipArchiveReader';

/** 归档清单结果 */
export interface ArchiveListValue {
  /** 成员列表（含目录与不安全路径，渲染层过滤） */
  members: ArchiveMember[];
  /** 是否因成员数上限截断 */
  truncated: boolean;
}

/** 归档成员读取结果 */
export interface ArchiveMemberValue {
  /** 选中成员 */
  member: ArchiveMember;
  /** 成员内容 */
  buffer: Buffer;
}

/** 校验归档文件本身（存在、非目录、大小上限） */
async function validateArchiveFile(filePath: string): Promise<MediaReadResult<Stats>> {
  try {
    const info = await stat(filePath);
    if (!info.isFile()) {
      return mediaReadFailure('read_failed', `归档路径不是文件: ${filePath}`);
    }
    if (info.size > ARCHIVE_MAX_ARCHIVE_BYTES) {
      return mediaReadFailure(
        'archive_too_large',
        `归档大小 ${info.size} 字节，超过上限 ${ARCHIVE_MAX_ARCHIVE_BYTES} 字节`,
      );
    }
    return { ok: true, value: info };
  } catch (error) {
    return mediaReadFailure(
      'read_failed',
      `无法访问归档文件: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/** 从文件状态构造缓存版本标识 */
function cacheIdentity(info: Stats): ArchiveCacheIdentity {
  return { ino: info.ino, mtimeMs: info.mtimeMs, ctimeMs: info.ctimeMs, size: info.size };
}

/** 按格式读取原始索引 */
async function loadIndex(input: {
  filePath: string;
  format: ArchiveFormat;
  info: Stats;
}): Promise<MediaReadResult<ArchiveIndexSnapshot>> {
  if (input.format === 'zip') {
    const result = await readZipIndex({ filePath: input.filePath, archiveSize: input.info.size });
    return result.ok
      ? { ok: true, value: { members: result.value.entries, truncated: result.value.truncated } }
      : result;
  }
  if (input.format === 'asar') {
    const result = await readAsarIndex({ filePath: input.filePath, archiveSize: input.info.size });
    return result.ok
      ? { ok: true, value: { members: result.value.entries, truncated: result.value.truncated } }
      : result;
  }
  if (input.format === 'iso') {
    const result = await readIsoIndex({ filePath: input.filePath, archiveSize: input.info.size });
    return result.ok
      ? { ok: true, value: { members: result.value.entries, truncated: result.value.truncated } }
      : result;
  }
  const result = await readTarIndex({ filePath: input.filePath });
  return result.ok
    ? { ok: true, value: { members: result.value.entries, truncated: result.value.truncated } }
    : result;
}

/** 读取归档索引（优先命中 LRU 缓存） */
async function loadIndexCached(input: {
  filePath: string;
  format: ArchiveFormat;
  info: Stats;
}): Promise<MediaReadResult<ArchiveIndexSnapshot>> {
  const identity = cacheIdentity(input.info);
  const cached = archiveIndexCache.get(input.filePath, identity);
  if (cached) {
    return { ok: true, value: cached };
  }
  const loaded = await loadIndex(input);
  if (loaded.ok) {
    archiveIndexCache.set(input.filePath, identity, loaded.value);
  }
  return loaded;
}

/** 列出归档成员 */
export async function listArchiveMembers(input: {
  filePath: string;
  format: ArchiveFormat;
}): Promise<MediaReadResult<ArchiveListValue>> {
  const infoResult = await validateArchiveFile(input.filePath);
  if (!infoResult.ok) {
    return infoResult;
  }
  const indexResult = await loadIndexCached({
    filePath: input.filePath,
    format: input.format,
    info: infoResult.value,
  });
  return indexResult.ok ? { ok: true, value: indexResult.value } : indexResult;
}

/** 读取 zip 成员（复用缓存索引中的本地头偏移） */
async function readZipMemberFromIndex(input: {
  filePath: string;
  archiveSize: number;
  member: ArchiveMember;
  maxBytes: number;
}): Promise<MediaReadResult<Buffer>> {
  const offset = input.member.locator?.zipLocalHeaderOffset;
  if (offset === undefined) {
    return mediaReadFailure('parse_failed', `zip 成员 ${input.member.name} 缺少本地头偏移`);
  }
  const entry: ZipEntry = { ...input.member, localHeaderOffset: offset };
  return readZipMember({
    filePath: input.filePath,
    archiveSize: input.archiveSize,
    entry,
    maxBytes: input.maxBytes,
  });
}

/** 读取归档单个成员 */
export async function readArchiveMember(input: {
  filePath: string;
  format: ArchiveFormat;
  memberName: string;
  maxBytes?: number;
}): Promise<MediaReadResult<ArchiveMemberValue>> {
  const infoResult = await validateArchiveFile(input.filePath);
  if (!infoResult.ok) {
    return infoResult;
  }
  const indexResult = await loadIndexCached({
    filePath: input.filePath,
    format: input.format,
    info: infoResult.value,
  });
  if (!indexResult.ok) {
    return indexResult;
  }
  const selection = selectArchiveMember(indexResult.value.members, input.memberName);
  if (!selection.ok) {
    return selection;
  }
  const maxBytes = input.maxBytes ?? ARCHIVE_MAX_MEMBER_BYTES;
  const selected = selection.value;
  if (selected.size > maxBytes) {
    return mediaReadFailure(
      'member_too_large',
      `成员 ${selected.name} 大小 ${selected.size} 字节，超过上限 ${maxBytes} 字节`,
    );
  }
  if (input.format === 'zip') {
    if ((selected.compressedSize ?? 0) > ARCHIVE_MAX_COMPRESSED_MEMBER_BYTES) {
      return mediaReadFailure(
        'member_too_large',
        `成员 ${selected.name} 压缩后 ${selected.compressedSize} 字节，超过读取上限 ${ARCHIVE_MAX_COMPRESSED_MEMBER_BYTES} 字节`,
      );
    }
    const readResult = await readZipMemberFromIndex({
      filePath: input.filePath,
      archiveSize: infoResult.value.size,
      member: selected,
      maxBytes,
    });
    return readResult.ok ? { ok: true, value: { member: selected, buffer: readResult.value } } : readResult;
  }
  if (input.format === 'asar') {
    const readResult = await readAsarMember({
      filePath: input.filePath,
      archiveSize: infoResult.value.size,
      entry: selected,
      maxBytes,
    });
    return readResult.ok ? { ok: true, value: { member: selected, buffer: readResult.value } } : readResult;
  }
  if (input.format === 'iso') {
    const readResult = await readIsoMember({
      filePath: input.filePath,
      entry: selected,
      maxBytes,
    });
    return readResult.ok ? { ok: true, value: { member: selected, buffer: readResult.value } } : readResult;
  }
  const readResult = await readTarMember({
    filePath: input.filePath,
    memberName: selected.name,
    maxBytes,
  });
  return readResult.ok ? { ok: true, value: { member: selected, buffer: readResult.value } } : readResult;
}
