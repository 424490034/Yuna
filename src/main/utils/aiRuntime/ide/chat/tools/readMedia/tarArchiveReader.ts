/**
 * tarArchiveReader — tar/tar.gz 成员索引与单成员读取
 * 使用已有 tar 依赖流式解析，不落盘；
 * 单成员读取只处理目标路径，并按声明大小与累计字节双重限流。
 */

import { list as tarList, type ReadEntry } from 'tar';

import {
  ARCHIVE_MAX_MEMBERS,
  ARCHIVE_MAX_MEMBER_BYTES,
  normalizeArchiveMemberName,
} from './archiveReadCore';
import {
  mediaReadFailure,
  type ArchiveMember,
  type MediaReadResult,
} from './mediaReadCoreTypes';

/** tar 索引结果 */
export interface TarIndex {
  /** 已解析成员 */
  entries: ArchiveMember[];
  /** 是否因成员数上限截断 */
  truncated: boolean;
}

/** 把 tar 条目转为归档成员 */
function toArchiveMember(entry: ReadEntry): ArchiveMember {
  return {
    name: entry.path,
    size: entry.size,
    compressedSize: entry.size,
    isDirectory: entry.type === 'Directory' || entry.path.endsWith('/'),
    ...(entry.mtime ? { mtimeMs: entry.mtime.getTime() } : {}),
  };
}

/** 读取 tar 成员索引（流式，达到成员上限后停止收集） */
export async function readTarIndex(input: { filePath: string }): Promise<MediaReadResult<TarIndex>> {
  const entries: ArchiveMember[] = [];
  let truncated = false;
  try {
    await tarList({
      file: input.filePath,
      onReadEntry: (entry) => {
        if (entries.length >= ARCHIVE_MAX_MEMBERS) {
          truncated = true;
          return;
        }
        entries.push(toArchiveMember(entry));
      },
    });
    return { ok: true, value: { entries, truncated } };
  } catch (error) {
    return mediaReadFailure(
      'parse_failed',
      `读取 tar 索引失败: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/** 读取 tar 单成员内容（不落盘） */
export async function readTarMember(input: {
  filePath: string;
  memberName: string;
  maxBytes?: number;
}): Promise<MediaReadResult<Buffer>> {
  const maxBytes = input.maxBytes ?? ARCHIVE_MAX_MEMBER_BYTES;
  const target = normalizeArchiveMemberName(input.memberName) ?? input.memberName;
  let result: Buffer | null = null;
  let tooLarge = false;
  try {
    await tarList({
      file: input.filePath,
      filter: (entryPath) => (normalizeArchiveMemberName(entryPath) ?? entryPath) === target,
      onReadEntry: (entry) => {
        const entryName = normalizeArchiveMemberName(entry.path) ?? entry.path;
        if (entryName !== target) {
          return;
        }
        if (entry.size > maxBytes) {
          tooLarge = true;
          return;
        }
        const chunks: Buffer[] = [];
        let total = 0;
        entry.on('data', (chunk: Buffer) => {
          if (tooLarge) {
            return;
          }
          if (total + chunk.length > maxBytes) {
            tooLarge = true;
            chunks.length = 0;
            return;
          }
          chunks.push(chunk);
          total += chunk.length;
        });
        entry.on('end', () => {
          if (!tooLarge) {
            result = Buffer.concat(chunks);
          }
        });
      },
    });
  } catch (error) {
    return mediaReadFailure(
      'read_failed',
      `读取 tar 成员失败: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (tooLarge) {
    return mediaReadFailure(
      'member_too_large',
      `成员 ${target} 解压后超过上限 ${maxBytes} 字节`,
    );
  }
  if (result === null) {
    return mediaReadFailure('member_not_found', `tar 中找不到成员: ${target}`);
  }
  return { ok: true, value: result };
}
