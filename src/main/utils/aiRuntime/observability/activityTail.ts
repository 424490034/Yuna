/**
 * activityTail — 增量 tail 读取（IO，字节偏移 + 半行缓冲）
 * 对持续追加的 transcript 文件按字节偏移增量读取：首次只取尾部 INITIAL_TAIL_BYTES，
 * 之后仅读新增字节；文件被轮转/截断（路径变化、size < offset、size 不变而 mtime 变化）
 * 时重置状态并丢弃首行残片。半行以字节缓冲保留到下次读取，避免多字节字符被切断；
 * 单次读取行数上限 MAX_LINES_PER_SYNC，未消费部分不回退偏移（下轮继续消费，不丢数据）；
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
  path: string;
  /** 已消费到的字节偏移 */
  offset: number;
  /** 上次读取时的 mtime（毫秒） */
  mtimeMs: number;
  /** 半行字节缓冲（保留跨块的多字节字符） */
  pending: Buffer;
  /** 最近行窗口 */
  window: string[];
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
      stat = { size: raw.size, mtimeMs: raw.mtimeMs };
    } catch {
      return { lines: [], reset: false, added: 0 };
    }
    return this.readWindowWithStat(filePath, stat, (start, end) =>
      fs.readFile(filePath).then((buf) => buf.subarray(start, end)),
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
    if (
      !state ||
      state.path !== filePath ||
      stat.size < state.offset ||
      (stat.size === state.offset && stat.mtimeMs !== state.mtimeMs)
    ) {
      // info 首次读取或文件被轮转/截断：回到尾部窗口并清空缓冲
      reset = state !== undefined;
      state = {
        path: filePath,
        offset: Math.max(0, stat.size - this.initialTailBytes),
        mtimeMs: 0,
        pending: Buffer.alloc(0),
        window: [],
      };
      this.states.set(filePath, state);
      reset = true;
    }
    if (stat.size === state.offset && stat.mtimeMs === state.mtimeMs) {
      return { lines: [...state.window], reset: false, added: 0 };
    }
    let chunk: Buffer;
    try {
      chunk = await reader(state.offset, stat.size);
    } catch {
      return { lines: [...state.window], reset, added: 0 };
    }
    const added = this.consume(state, chunk, stat);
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

  /**
   * 消费字节块：半行缓冲 → 完整行拆分 → 行数上限 → 窗口裁剪
   * 超过上限时偏移只推进到已消费行，未消费行留待下轮（不丢数据）
   */
  private consume(
    state: TranscriptTailState,
    chunk: Buffer,
    stat: TailFileStat,
  ): number {
    const text = Buffer.concat([state.pending, chunk]);
    // info 仅消费到最后一个换行符：其后为半行，保留为字节缓冲
    const lastNewline = text.lastIndexOf(0x0a);
    if (lastNewline < 0) {
      state.pending = text;
      state.offset = stat.size;
      return 0;
    }
    const completePortion = text.subarray(0, lastNewline + 1);
    const allLines = splitLines(completePortion);
    const limit = this.maxLines;
    const consumedLines = allLines.length > limit ? allLines.slice(0, limit) : allLines;
    const consumedBytes = consumedLines.reduce(
      (sum, line) => sum + Buffer.byteLength(line, 'utf8') + 1,
      0,
    );
    const consumed = consumedLines.filter((line) => line.trim().length > 0);
    state.offset += consumedBytes;
    if (consumedLines.length < allLines.length) {
      // info 未消费的完整行 + 半行一起留到下一轮，偏移不回退也不丢数据
      state.pending = text.subarray(consumedBytes);
    } else {
      state.pending = text.subarray(lastNewline + 1);
    }
    if (consumed.length > 0) {
      const merged = [...state.window, ...consumed];
      state.window =
        merged.length > this.maxLines ? merged.slice(merged.length - this.maxLines) : merged;
    }
    return consumed.length;
  }
}

/** 按 \n 拆行并去掉行尾 \r */
function splitLines(buffer: Buffer): string[] {
  const lines = buffer.toString('utf8').split('\n');
  // info 完整块以换行结尾时会多出末尾空串，不属于一行，移除后偏移计算才准确
  if (lines.length > 0 && lines[lines.length - 1] === '') {
    lines.pop();
  }
  return lines.map((line) => (line.endsWith('\r') ? line.slice(0, -1) : line));
}
