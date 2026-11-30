/**
 * archive 转录有界扫描
 *
 * 口径：
 * - 正向/反向分块读取，只消费预算窗口内的字节，不整块读入大文件；
 * - 坏行跳过并计数，读到指定用户轮数即提前停止；
 * - 输出条目方向与扫描方向一致，供轮次装配层使用。
 */

import * as fs from 'node:fs/promises';

import { isUserPromptEntry } from './sessionArchiveTranscriptProject';
import type { SessionEntry } from './sessionEntriesCore';
import { createSessionEntryLoader } from './sessionMigrationCore';

/** 分块字节数 */
const CHUNK_BYTES = 64 * 1024;

/** 换行字节 */
const NEWLINE = 0x0a;

/** 正向扫描硬上限（按轮次选择时使用，仍为有界读取） */
export const MAX_FORWARD_SCAN_BYTES = 4 * 1024 * 1024;

/** 扫描入参 */
export interface ArchiveTranscriptScanInput {
  /** 会话文件 */
  file: string;
  /** 文件头版本 */
  headerVersion: number;
  /** 正文起点 */
  headerEnd: number;
  /** 文件总字节数 */
  sizeBytes: number;
  /** 扫描方向 */
  direction: 'forward' | 'reverse';
  /** 最大读取字节数 */
  maxScanBytes: number;
  /** 收集到指定用户轮数后提前停止 */
  stopAfterUserTurns?: number;
}

/** 扫描结果 */
export interface ArchiveTranscriptScanResult {
  /** 已解析条目（forward 为正序，reverse 为倒序） */
  entries: SessionEntry[];
  /** 实际读取字节数 */
  bytesRead: number;
  /** 是否未覆盖整个文件 */
  truncated: boolean;
  /** 损坏行数 */
  corruptLines: number;
}

/** 单行解析结果 */
interface ParsedLine {
  /** 合法 entry */
  entry?: SessionEntry;
  /** 是否为损坏行 */
  corrupt: boolean;
}

/** 解析单行 */
function parseLine(
  line: string,
  loadEntry: ReturnType<typeof createSessionEntryLoader>,
): ParsedLine {
  if (!line.trim()) {
    return { corrupt: false };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(line) as unknown;
  } catch {
    return { corrupt: true };
  }
  const entry = loadEntry(raw);
  return entry ? { entry, corrupt: false } : { corrupt: true };
}

/** 正向有界扫描 */
async function scanForward(
  input: ArchiveTranscriptScanInput,
): Promise<ArchiveTranscriptScanResult> {
  const handle = await fs.open(input.file, 'r');
  const loadEntry = createSessionEntryLoader({ headerVersion: input.headerVersion });
  const entries: SessionEntry[] = [];
  let corruptLines = 0;
  let bytesRead = 0;
  let position = input.headerEnd;
  let pending = Buffer.alloc(0);
  let userTurns = 0;
  let stopped = false;
  try {
    while (position < input.sizeBytes && bytesRead < input.maxScanBytes) {
      const length = Math.min(CHUNK_BYTES, input.sizeBytes - position, input.maxScanBytes - bytesRead);
      const buffer = Buffer.alloc(length);
      const { bytesRead: got } = await handle.read(buffer, 0, length, position);
      if (got <= 0) break;
      bytesRead += got;
      position += got;
      const combined = pending.length > 0
        ? Buffer.concat([pending, buffer.subarray(0, got)])
        : buffer.subarray(0, got);
      let start = 0;
      while (start < combined.length) {
        const newline = combined.indexOf(NEWLINE, start);
        if (newline < 0) break;
        const segment = combined.subarray(start, newline);
        start = newline + 1;
        if (segment.length === 0) continue;
        const parsed = parseLine(segment.toString('utf-8'), loadEntry);
        if (parsed.corrupt) {
          corruptLines += 1;
          continue;
        }
        if (!parsed.entry) continue;
        entries.push(parsed.entry);
        if (isUserPromptEntry(parsed.entry)) {
          userTurns += 1;
          if (input.stopAfterUserTurns !== undefined && userTurns >= input.stopAfterUserTurns) {
            stopped = true;
            break;
          }
        }
      }
      pending = combined.subarray(start);
      if (stopped) break;
    }
    if (!stopped && position >= input.sizeBytes && pending.length > 0) {
      const parsed = parseLine(pending.toString('utf-8'), loadEntry);
      if (parsed.corrupt) corruptLines += 1;
      else if (parsed.entry) entries.push(parsed.entry);
    }
    return {
      entries,
      bytesRead,
      truncated: stopped || position < input.sizeBytes,
      corruptLines,
    };
  } finally {
    await handle.close();
  }
}

/** 反向有界扫描 */
async function scanReverse(
  input: ArchiveTranscriptScanInput,
): Promise<ArchiveTranscriptScanResult> {
  const handle = await fs.open(input.file, 'r');
  const loadEntry = createSessionEntryLoader({ headerVersion: input.headerVersion });
  const entries: SessionEntry[] = [];
  let corruptLines = 0;
  let bytesRead = 0;
  let position = input.sizeBytes;
  let pending = Buffer.alloc(0);
  let userTurns = 0;
  let stopped = false;
  try {
    while (position > input.headerEnd) {
      if (bytesRead >= input.maxScanBytes) {
        stopped = true;
        break;
      }
      if (input.stopAfterUserTurns !== undefined && userTurns >= input.stopAfterUserTurns) {
        stopped = true;
        break;
      }
      const length = Math.min(CHUNK_BYTES, position - input.headerEnd, input.maxScanBytes - bytesRead);
      const begin = position - length;
      const buffer = Buffer.alloc(length);
      const { bytesRead: got } = await handle.read(buffer, 0, length, begin);
      if (got <= 0) break;
      bytesRead += got;
      position = begin;
      const combined = pending.length > 0
        ? Buffer.concat([buffer.subarray(0, got), pending])
        : buffer.subarray(0, got);
      let segmentEnd = combined.length;
      while (segmentEnd > 0) {
        const newline = combined.lastIndexOf(NEWLINE, segmentEnd - 1);
        if (newline < 0) break;
        const segment = combined.subarray(newline + 1, segmentEnd);
        segmentEnd = newline;
        if (segment.length === 0) continue;
        const parsed = parseLine(segment.toString('utf-8'), loadEntry);
        if (parsed.corrupt) {
          corruptLines += 1;
          continue;
        }
        if (!parsed.entry) continue;
        entries.push(parsed.entry);
        if (isUserPromptEntry(parsed.entry)) {
          userTurns += 1;
          if (input.stopAfterUserTurns !== undefined && userTurns >= input.stopAfterUserTurns) {
            stopped = true;
            break;
          }
        }
      }
      pending = combined.subarray(0, segmentEnd);
      if (stopped) break;
    }
    const reachedStart = position <= input.headerEnd;
    if (!stopped && reachedStart && pending.length > 0) {
      const parsed = parseLine(pending.toString('utf-8'), loadEntry);
      if (parsed.corrupt) corruptLines += 1;
      else if (parsed.entry) entries.push(parsed.entry);
    }
    return {
      entries,
      bytesRead,
      truncated: stopped || position > input.headerEnd,
      corruptLines,
    };
  } finally {
    await handle.close();
  }
}

/**
 * 扫描会话条目（有界）
 *
 * @param input 扫描入参
 * @returns 条目、读取字节与截断标记
 */
export async function scanArchiveTranscriptEntries(
  input: ArchiveTranscriptScanInput,
): Promise<ArchiveTranscriptScanResult> {
  return input.direction === 'forward' ? scanForward(input) : scanReverse(input);
}
