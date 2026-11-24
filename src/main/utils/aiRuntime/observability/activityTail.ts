/**
 * activityTail — 增量 tail 读取（IO，字节偏移 + 半行缓冲）
 * 对持续追加的 transcript 文件按字节偏移增量读取：首次只取尾部 INITIAL_TAIL_BYTES，
 * 之后仅读新增字节；文件被轮转/截断（标识变化、size 小于水位、size 不变而 mtime 变化）
 * 时重置状态并丢弃首行残片。半行以字节缓冲保留到下次读取，避免多字节字符被切断；
 * 单次读取行数上限 min(maxLines, MAX_LINES_PER_SYNC)，未消费部分不回退偏移（下轮继续消费，不丢数据）；
 * 行窗口只保留最近 maxLines 行（活动面板语义）。
 */

import fs from 'node:fs/promises';

/** 首次读取的尾部字节数 */
export const INITIAL_TAIL_BYTES = 256 * 1024;

/** 单次同步处理的行数上限 */
export const MAX_LINES_PER_SYNC = 256;

/** 行窗口默认保留行数 */
export const DEFAULT_MAX_LINES = 256;

/** 单文件读取状态 */
interface TranscriptTailState {
  /** 待消费区间起始字节（pending 即从此处开始） */
  offset: number;
  /** 上次读取时的 mtime（毫秒） */
  mtimeMs: number;
  /** 文件标识（dev:ino），用于轮转检测 */
  identity?: string;
  /** 半行字节缓冲（保留跨块的多字节字符） */
  pending: Buffer;
  /** 最近行窗口 */
  window: string[];
  /** 首轮从文件中段开始，需丢弃首行残片 */
  discardLeadingPartial: boolean;
}

/** 读取结果 */
export interface TailReadResult {
  /** 当前行窗口（最近 maxLines 行） */
  lines: string[];
  /** 本轮是否发生重置（首次读取 / 轮转 / 截断） */
  reset: boolean;
  /** 本轮新增行数 */
  added: number;
}

/** 文件状态（注入以便测试，等价 fs.Stats 子集） */
export interface TailFileStat {
  size: number;
  mtimeMs: number;
  /** 文件标识（可选，用于轮转判定） */
  identity?: string;
}

/**
 * 增量行窗口读取器：每个文件维护 offset / 半行缓冲 / 行窗口
 */
export class IncrementalJsonlTail {
  private readonly states = new Map<string, TranscriptTailState>();
  private readonly initialTailBytes: number;
  private readonly maxLines: number;

  constructor(options?: { initialTailBytes?: number; maxLines?: number }) {
    this.initialTailBytes = options?.initialTailBytes ?? INITIAL_TAIL_BYTES;
    this.maxLines = options?.maxLines ?? DEFAULT_MAX_LINES;
  }

  /** 读取新增内容并返回当前行窗口 */
  async readWindow(filePath: string): Promise<TailReadResult> {
    let stat: TailFileStat;
    try {
      const raw = await fs.stat(filePath);
      stat = {
        size: raw.size,
        mtimeMs: raw.mtimeMs,
        identity: `${raw.dev}:${raw.ino}:${raw.birthtimeMs}`,
      };
    } catch {
      return { lines: [], reset: false, added: 0 };
    }
    return this.readWindowWithStat(filePath, stat, (start, end) =>
      readRange(filePath, start, end),
    );
  }

  /**
   * 按已给定 stat 与读取器推进窗口（测试可注入读取器，避免真实 IO）
   * reader 返回 [start, end) 区间的字节
   */
  async readWindowWithStat(
    filePath: string,
    stat: TailFileStat,
    reader: (start: number, end: number) => Promise<Buffer>,
  ): Promise<TailReadResult> {
    let state = this.states.get(filePath);
    let reset = false;
    if (!state || this.shouldReset(state, stat)) {
      // info 首次读取或文件被轮转/截断：回到尾部窗口并清空缓冲
      const start = Math.max(0, stat.size - this.initialTailBytes);
      state = {
        offset: start,
        mtimeMs: 0,
        identity: stat.identity,
        pending: Buffer.alloc(0),
        window: [],
        discardLeadingPartial: start > 0,
      };
      this.states.set(filePath, state);
      reset = true;
    }
    const watermark = state.offset + state.pending.length;
    if (stat.size === watermark && stat.mtimeMs === state.mtimeMs) {
      return { lines: [...state.window], reset, added: 0 };
    }
    let chunk: Buffer;
    try {
      chunk = await reader(watermark, stat.size);
    } catch {
      return { lines: [...state.window], reset, added: 0 };
    }
    const added = this.consume(state, chunk);
    state.mtimeMs = stat.mtimeMs;
    return { lines: [...state.window], reset, added };
  }

  /** 丢弃某文件状态（会话结束/文件删除） */
  forget(filePath: string): void {
    this.states.delete(filePath);
  }

  /** 清空全部状态 */
  clear(): void {
    this.states.clear();
  }

  /** 判断是否需要重置（路径变化 / 标识变化 / 截断 / 同水位改写） */
  private shouldReset(state: TranscriptTailState, stat: TailFileStat): boolean {
    const watermark = state.offset + state.pending.length;
    if (stat.size < watermark) return true;
    if (state.identity && stat.identity && state.identity !== stat.identity) return true;
    return stat.size === watermark && stat.mtimeMs !== state.mtimeMs;
  }

  /**
   * 消费字节块：丢弃首行残片 → 完整行拆分 → 行数上限 → 窗口裁剪
   * 超过上限时 offset 只推进到已消费行，未消费字节留待下轮（不丢数据）
   */
  private consume(state: TranscriptTailState, chunk: Buffer): number {
    const text = state.pending.length > 0 ? Buffer.concat([state.pending, chunk]) : chunk;
    let consumedBytes = 0;
    if (state.discardLeadingPartial) {
      const newline = text.indexOf(0x0a);
      // info 尚无换行，保留缓冲等待下一轮补齐，offset 不推进
      if (newline < 0) {
        state.pending = text;
        return 0;
      }
      consumedBytes = newline + 1;
      state.discardLeadingPartial = false;
    }
    const body = text.subarray(consumedBytes);
    const lineLimit = Math.min(this.maxLines, MAX_LINES_PER_SYNC);
    const lines: string[] = [];
    let cursor = 0;
    while (lines.length < lineLimit) {
      const newline = body.indexOf(0x0a, cursor);
      if (newline < 0) break;
      const decoded = decodeLine(body.subarray(cursor, newline));
      cursor = newline + 1;
      if (decoded.trim().length > 0) lines.push(decoded);
    }
    state.offset += consumedBytes + cursor;
    state.pending = body.subarray(cursor);
    if (lines.length > 0) {
      const merged = [...state.window, ...lines];
      state.window =
        merged.length > this.maxLines ? merged.slice(merged.length - this.maxLines) : merged;
    }
    return lines.length;
  }
}

/** 按字节区间读取文件（只读所需片段，避免整文件载入） */
async function readRange(filePath: string, start: number, end: number): Promise<Buffer> {
  const length = end - start;
  if (length <= 0) return Buffer.alloc(0);
  const handle = await fs.open(filePath, 'r');
  try {
    const buffer = Buffer.allocUnsafe(length);
    let total = 0;
    while (total < length) {
      const { bytesRead } = await handle.read(buffer, total, length - total, start + total);
      if (bytesRead === 0) break;
      total += bytesRead;
    }
    return buffer.subarray(0, total);
  } finally {
    await handle.close();
  }
}

/** 解码单行并去掉行尾 \r */
function decodeLine(bytes: Buffer): string {
  const line = bytes.toString('utf8');
  return line.endsWith('\r') ? line.slice(0, -1) : line;
}
