/**
 * archiveFileIO — 归档读取的按位置精确读取工具。
 */

import type { FileHandle } from 'node:fs/promises';

/** 按位置精确读取指定长度（处理短读） */
export async function readExact(
  handle: FileHandle,
  length: number,
  position: number,
): Promise<Buffer> {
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
