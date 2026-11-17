/**
 * 调试包日志尾读取：按字节与行数双重上限截取，保留最新内容。
 *
 * 口径：
 * - 先按字节上限取文件尾部，从中间截断时丢弃首个半行；
 * - 再按行数上限保留最后 N 行；
 * - 文件缺失或读取失败返回空串，不抛错。
 */

import { open, stat, type FileHandle } from 'node:fs/promises';

/** 单文件最多加载的行数 */
export const DEBUG_LOG_MAX_LINES = 5000;

/** 单文件最多读取的尾字节数（2 MiB） */
export const DEBUG_LOG_MAX_BYTES = 2 * 1024 * 1024;

/** 尾读取选项 */
export interface DebugLogTailOptions {
  /** 最多行数，缺省 5000 */
  maxLines?: number;
  /** 最多字节数，缺省 2 MiB */
  maxBytes?: number;
}

/**
 * 取文本最后 N 行；从行中间开始时先丢弃首个半行。
 * @param text 原始文本
 * @param startsMidLine 是否从行中间开始
 * @param limit 保留行数
 * @returns 截取后的文本
 */
export function lastLinesFromText(text: string, startsMidLine: boolean, limit: number): string {
  const lines = text.split('\n');
  if (startsMidLine) {
    lines.shift();
  }
  const count = Math.max(1, Math.floor(limit));
  return lines.slice(-count).join('\n');
}

/**
 * 按字节与行数上限截取文本尾部。
 * @param text 原始文本
 * @param options 上限
 * @returns 截取后的文本
 */
export function readLogTailFromText(text: string, options: DebugLogTailOptions = {}): string {
  const maxBytes = Math.max(1, options.maxBytes ?? DEBUG_LOG_MAX_BYTES);
  const maxLines = Math.max(1, options.maxLines ?? DEBUG_LOG_MAX_LINES);
  const buffer = Buffer.from(text, 'utf8');
  if (buffer.byteLength <= maxBytes) {
    return lastLinesFromText(text, false, maxLines);
  }
  // 按 UTF-8 边界回退到字符起点，避免解码出替换字符
  let start = buffer.byteLength - maxBytes;
  while (start < buffer.byteLength && (buffer[start] & 0xc0) === 0x80) {
    start += 1;
  }
  const tail = buffer.subarray(start).toString('utf8');
  return lastLinesFromText(tail, true, maxLines);
}

/**
 * 读取日志文件尾部，缺失或失败返回空串。
 * @param filePath 日志文件路径
 * @param options 上限
 * @returns 尾部文本
 */
export async function readLogTail(filePath: string, options: DebugLogTailOptions = {}): Promise<string> {
  const maxBytes = Math.max(1, options.maxBytes ?? DEBUG_LOG_MAX_BYTES);
  const maxLines = Math.max(1, options.maxLines ?? DEBUG_LOG_MAX_LINES);
  let handle: FileHandle | undefined;
  try {
    const info = await stat(filePath);
    if (!info.isFile()) {
      return '';
    }
    const length = Math.min(info.size, maxBytes);
    const position = Math.max(0, info.size - length);
    const buffer = Buffer.alloc(length);
    handle = await open(filePath, 'r');
    await handle.read(buffer, 0, length, position);
    const text = buffer.toString('utf8');
    return lastLinesFromText(text, position > 0, maxLines);
  } catch {
    return '';
  } finally {
    await handle?.close().catch(() => undefined);
  }
}
