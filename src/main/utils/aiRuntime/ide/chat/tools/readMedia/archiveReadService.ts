/**
 * archiveReadService — zip/tar 归档读取服务层
 * 负责文件大小校验、格式分派与成员选择；
 * 解析细节分别由 zip/tar 读取器承担，失败统一转为可读错误。
 */

import { stat } from 'node:fs/promises';

import {
  ARCHIVE_MAX_ARCHIVE_BYTES,
  ARCHIVE_MAX_COMPRESSED_MEMBER_BYTES,
  ARCHIVE_MAX_MEMBER_BYTES,
  selectArchiveMember,
} from './archiveReadCore';
import {
  mediaReadFailure,
  type ArchiveFormat,
  type ArchiveMember,
  type MediaReadResult,
} from './mediaReadCoreTypes';
import { readTarIndex, readTarMember } from './tarArchiveReader';
import { readZipIndex, readZipMember } from './zipArchiveReader';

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
async function validateArchiveFile(
  filePath: string,
): Promise<MediaReadResult<number>> {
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
    return { ok: true, value: info.size };
  } catch (error) {
    return mediaReadFailure(
      'read_failed',
      `无法访问归档文件: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/** 列出归档成员 */
export async function listArchiveMembers(input: {
  filePath: string;
  format: ArchiveFormat;
}): Promise<MediaReadResult<ArchiveListValue>> {
  const sizeResult = await validateArchiveFile(input.filePath);
  if (!sizeResult.ok) {
    return sizeResult;
  }
  if (input.format === 'zip') {
    const indexResult = await readZipIndex({
      filePath: input.filePath,
      archiveSize: sizeResult.value,
    });
    return indexResult.ok
      ? { ok: true, value: { members: indexResult.value.entries, truncated: indexResult.value.truncated } }
      : indexResult;
  }
  const indexResult = await readTarIndex({ filePath: input.filePath });
  return indexResult.ok
    ? { ok: true, value: { members: indexResult.value.entries, truncated: indexResult.value.truncated } }
    : indexResult;
}

/** 读取归档单个成员 */
export async function readArchiveMember(input: {
  filePath: string;
  format: ArchiveFormat;
  memberName: string;
  maxBytes?: number;
}): Promise<MediaReadResult<ArchiveMemberValue>> {
  const sizeResult = await validateArchiveFile(input.filePath);
  if (!sizeResult.ok) {
    return sizeResult;
  }
  const listResult = await listArchiveMembers({
    filePath: input.filePath,
    format: input.format,
  });
  if (!listResult.ok) {
    return listResult;
  }
  const selection = selectArchiveMember(listResult.value.members, input.memberName);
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
    if (selected.compressedSize > ARCHIVE_MAX_COMPRESSED_MEMBER_BYTES) {
      return mediaReadFailure(
        'member_too_large',
        `成员 ${selected.name} 压缩后 ${selected.compressedSize} 字节，超过读取上限 ${ARCHIVE_MAX_COMPRESSED_MEMBER_BYTES} 字节`,
      );
    }
    const zipIndex = await readZipIndex({
      filePath: input.filePath,
      archiveSize: sizeResult.value,
    });
    if (!zipIndex.ok) {
      return zipIndex;
    }
    const entry = zipIndex.value.entries.find((item) => item.name === selected.name);
    if (!entry) {
      return mediaReadFailure('member_not_found', `zip 索引中找不到成员: ${selected.name}`);
    }
    const readResult = await readZipMember({
      filePath: input.filePath,
      archiveSize: sizeResult.value,
      entry,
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
