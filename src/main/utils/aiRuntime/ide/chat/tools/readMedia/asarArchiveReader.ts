/**
 * asarArchiveReader — Electron ASAR 索引与单成员读取。
 *
 * 只解析 Pickle 头部的 JSON 索引，成员负载按偏移惰性读取；
 * 支持 unpacked 成员，并校验头部/成员边界与大小上限。
 */

import { open, readFile, type FileHandle } from 'node:fs/promises';

import { readExact } from './archiveFileIO';
import { ARCHIVE_MAX_COMPRESSED_MEMBER_BYTES, ARCHIVE_MAX_MEMBERS } from './archiveReadCore';
import {
  parseAsarHeader,
  parseAsarPrefix,
  type AsarDirectoryNode,
  type AsarNode,
} from './asarHeaderCore';
import {
  mediaReadFailure,
  type ArchiveMember,
  type MediaReadResult,
} from './mediaReadCoreTypes';

/** ASAR 索引结果 */
export interface AsarIndex {
  /** 已解析成员 */
  entries: ArchiveMember[];
  /** 是否因成员数上限截断 */
  truncated: boolean;
}

/** 目录遍历工作项 */
interface AsarWorkItem {
  /** 父路径 */
  parentPath: string;
  /** 节点名 */
  name: string;
  /** 原始节点 */
  node: AsarNode;
}


/** 判定节点是否目录 */
function isDirectoryNode(node: AsarNode): node is AsarDirectoryNode {
  return typeof node === 'object' && node !== null && 'files' in node;
}

/** 判定节点是否链接 */
function isLinkNode(node: AsarNode): node is { link: string } {
  return typeof node === 'object' && node !== null && 'link' in node;
}

/** 校验成员名不含路径分隔与穿越段 */
function isValidNodeName(name: string): boolean {
  return Boolean(name) && name !== '.' && name !== '..' && !/[/\\\0]/.test(name);
}

/** 遍历节点树生成成员索引 */
function collectEntries(
  root: AsarDirectoryNode,
  filePath: string,
  dataOffset: number,
  archiveSize: number,
): AsarIndex {
  const entries: ArchiveMember[] = [];
  const stack: AsarWorkItem[] = [];
  let truncated = false;
  const schedule = (files: Record<string, AsarNode>, parentPath: string): void => {
    for (const name of Object.keys(files)) {
      stack.push({ parentPath, name, node: files[name] });
    }
  };
  schedule(root.files, '');
  while (stack.length > 0) {
    if (entries.length >= ARCHIVE_MAX_MEMBERS) {
      truncated = true;
      break;
    }
    const current = stack.pop() as AsarWorkItem;
    if (!isValidNodeName(current.name)) {
      continue;
    }
    const pathName = current.parentPath ? `${current.parentPath}/${current.name}` : current.name;
    if (isLinkNode(current.node)) {
      continue;
    }
    if (isDirectoryNode(current.node)) {
      entries.push({ name: pathName, size: 0, compressedSize: 0, isDirectory: true });
      schedule(current.node.files, pathName);
      continue;
    }
    const size = current.node.size;
    if (!Number.isSafeInteger(size) || size < 0) {
      throw new Error(`member '${pathName}' has an invalid size`);
    }
    if (size > ARCHIVE_MAX_COMPRESSED_MEMBER_BYTES) {
      throw new Error(`member '${pathName}' exceeds the readable size limit`);
    }
    if (current.node.unpacked === true) {
      entries.push({
        name: pathName,
        size,
        compressedSize: size,
        isDirectory: false,
        locator: { asarUnpackedPath: `${filePath}.unpacked/${pathName}` },
      });
      continue;
    }
    const offsetText = current.node.offset;
    if (typeof offsetText !== 'string' || !/^\d+$/.test(offsetText)) {
      throw new Error(`member '${pathName}' has an invalid offset`);
    }
    const offset = dataOffset + Number(offsetText);
    if (!Number.isSafeInteger(offset) || offset + size > archiveSize) {
      throw new Error(`member '${pathName}' extends beyond archive boundary`);
    }
    entries.push({
      name: pathName,
      size,
      compressedSize: size,
      isDirectory: false,
      locator: { asarOffset: offset },
    });
  }
  return { entries, truncated };
}

/** 读取 ASAR 成员索引 */
export async function readAsarIndex(input: {
  filePath: string;
  archiveSize: number;
}): Promise<MediaReadResult<AsarIndex>> {
  let handle: FileHandle | null = null;
  try {
    handle = await open(input.filePath, 'r');
    const prefix = await readExact(handle, 16, 0);
    const { headerSize, jsonSize } = parseAsarPrefix(prefix);
    const dataOffset = 8 + headerSize;
    if (dataOffset > input.archiveSize) {
      return mediaReadFailure('parse_failed', 'asar 头部越界');
    }
    const header = await readExact(handle, headerSize, 8);
    const root = parseAsarHeader(header, jsonSize);
    return {
      ok: true,
      value: collectEntries(root, input.filePath, dataOffset, input.archiveSize),
    };
  } catch (error) {
    return mediaReadFailure(
      'parse_failed',
      `读取 asar 索引失败: ${error instanceof Error ? error.message : String(error)}`,
    );
  } finally {
    await handle?.close().catch(() => undefined);
  }
}

/** 读取 ASAR 单成员内容 */
export async function readAsarMember(input: {
  filePath: string;
  archiveSize: number;
  entry: ArchiveMember;
  maxBytes: number;
}): Promise<MediaReadResult<Buffer>> {
  if (input.entry.size > input.maxBytes) {
    return mediaReadFailure(
      'member_too_large',
      `成员 ${input.entry.name} 大小 ${input.entry.size} 字节，超过上限 ${input.maxBytes} 字节`,
    );
  }
  const locator = input.entry.locator;
  if (locator?.asarUnpackedPath) {
    try {
      const bytes = await readFile(locator.asarUnpackedPath);
      if (bytes.length > input.maxBytes) {
        return mediaReadFailure(
          'member_too_large',
          `成员 ${input.entry.name} 超过上限 ${input.maxBytes} 字节`,
        );
      }
      return { ok: true, value: bytes };
    } catch (error) {
      return mediaReadFailure(
        'read_failed',
        `读取 asar 解包成员失败: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
  if (locator?.asarOffset === undefined) {
    return mediaReadFailure('parse_failed', `成员 ${input.entry.name} 缺少读取偏移`);
  }
  let handle: FileHandle | null = null;
  try {
    handle = await open(input.filePath, 'r');
    return { ok: true, value: await readExact(handle, input.entry.size, locator.asarOffset) };
  } catch (error) {
    return mediaReadFailure(
      'read_failed',
      `读取 asar 成员失败: ${error instanceof Error ? error.message : String(error)}`,
    );
  } finally {
    await handle?.close().catch(() => undefined);
  }
}


