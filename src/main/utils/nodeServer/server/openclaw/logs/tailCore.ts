// info 日志尾部读取核心：从文件末尾按 64KB 分块回读，避免整文件读取

import { promises as fsPromises } from 'node:fs';

/** 单次回读分块大小（字节） */
export const LOG_TAIL_CHUNK_BYTES = 64 * 1024;

/** 单次尾部读取上限（字节，避免超大文件无界回读） */
export const LOG_TAIL_MAX_BYTES = 2 * 1024 * 1024;

/**
 * 读取文件最后 N 行。
 * @param filePath 日志文件路径
 * @param tailLines 需要的尾部行数
 * @returns 尾部文本（保留原始换行）
 */
export async function readTailText(
  filePath: string,
  tailLines: number,
): Promise<string> {
  const wanted = Number.isFinite(tailLines)
    ? Math.max(1, Math.floor(tailLines))
    : 100;
  const handle = await fsPromises.open(filePath, 'r');
  try {
    const stat = await handle.stat();
    let position = stat.size;
    let content = '';
    let scannedBytes = 0;
    let lineCount = 0;
    // info 从文件末尾向前回读，直到行数足够或达到读取上限
    while (
      position > 0 &&
      lineCount <= wanted &&
      scannedBytes < LOG_TAIL_MAX_BYTES
    ) {
      const bytes = Math.min(
        LOG_TAIL_CHUNK_BYTES,
        position,
        LOG_TAIL_MAX_BYTES - scannedBytes,
      );
      position -= bytes;
      const buffer = Buffer.allocUnsafe(bytes);
      const { bytesRead } = await handle.read(buffer, 0, bytes, position);
      if (bytesRead <= 0) {
        break;
      }
      content = buffer.subarray(0, bytesRead).toString('utf8') + content;
      scannedBytes += bytesRead;
      lineCount = content.split('\n').length - 1;
    }
    const lines = content.split('\n');
    return lines.slice(-wanted).join('\n');
  } finally {
    await handle.close();
  }
}
