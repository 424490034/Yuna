/**
 * cordisJobsService.ring — 任务输出环与拉取泵。
 *
 * 口径：
 *   - 输出环按 UTF-8 字节偏移保存块，头部淘汰不移动已分配偏移
 *   - 拉取泵按固定节拍把声明式输出源写入输出环，结算前做最后一次排空
 */
import type {
  IdeCordisJobAppendOptions,
  IdeCordisJobChunk,
  IdeCordisJobOutputRead,
  IdeCordisJobOutputSource,
} from './cordisJobsService.types';

/** 输出环内部块记录 */
interface RingChunk {
  /** 首字节绝对偏移 */
  at: number;
  /** 块文本 */
  text: string;
  /** 块字节长度 */
  bytes: number;
  /** 流标签 */
  channel?: 'stdout' | 'stderr' | 'log';
  /** 之前存在丢失字节 */
  gapBefore?: true;
}

/**
 * 截取不超过字节上限的 UTF-8 安全尾部
 *
 * @param text 原始文本
 * @param maxBytes 保留字节上限
 * @returns 保留尾部文本与精确字节数
 */
function utf8Tail(text: string, maxBytes: number): { text: string; bytes: number } {
  const raw = Buffer.from(text, 'utf8');
  let start = raw.length - maxBytes;
  while (start < raw.length && (raw[start] & 192) === 128) {
    start += 1;
  }
  const tail = raw.subarray(start);
  return {
    text: tail.toString('utf8'),
    bytes: tail.length,
  };
}

/** 有界输出环 */
export class JobOutputRing {
  /** 保留块（按偏移升序） */
  private readonly chunks: RingChunk[] = [];
  /** 保留块总字节数 */
  private retainedBytes = 0;
  /** 历史写入总字节数（下一块起始偏移） */
  total = 0;
  /** 最旧保留字节偏移（无保留块时等于 total） */
  earliest = 0;

  /**
   * 追加一个块并按上限裁剪头部
   *
   * @param text 块文本
   * @param options 流标签与丢失标记
   * @param cap 保留字节上限
   * @returns 空块返回 false
   */
  append(text: string, options: IdeCordisJobAppendOptions | undefined, cap: number): boolean {
    if (text.length === 0) {
      return false;
    }
    const bytes = Buffer.byteLength(text, 'utf8');
    this.chunks.push({
      at: this.total,
      text,
      bytes,
      ...(options?.channel !== undefined ? { channel: options.channel } : {}),
      ...(options?.gapBefore !== undefined ? { gapBefore: options.gapBefore } : {}),
    });
    this.total += bytes;
    this.retainedBytes += bytes;
    this.trim(cap);
    return true;
  }

  /**
   * 裁剪头部直到总字节不超过上限
   *
   * @param cap 保留字节上限
   */
  trim(cap: number): void {
    while (this.retainedBytes > cap && this.chunks.length > 1) {
      const dropped = this.chunks.shift();
      if (dropped === undefined) {
        break;
      }
      this.retainedBytes -= dropped.bytes;
    }
    const single = this.chunks.length === 1 ? this.chunks[0] : undefined;
    if (single !== undefined && single.bytes > cap) {
      const tail = utf8Tail(single.text, cap);
      single.at += single.bytes - tail.bytes;
      single.text = tail.text;
      single.bytes = tail.bytes;
      single.gapBefore = true;
      this.retainedBytes = tail.bytes;
    }
    this.earliest = this.chunks[0]?.at ?? this.total;
  }

  /**
   * 取与 `[from, total)` 重叠的保留块（返回全新对象）
   *
   * @param from 起始字节偏移
   * @returns 块数组、续读偏移与丢失标记
   */
  readFrom(from: number): IdeCordisJobOutputRead {
    const chunks: IdeCordisJobChunk[] = [];
    for (const chunk of this.chunks) {
      if (chunk.at + chunk.bytes <= from) {
        continue;
      }
      chunks.push({
        at: chunk.at,
        text: chunk.text,
        ...(chunk.channel !== undefined ? { channel: chunk.channel } : {}),
        ...(chunk.gapBefore !== undefined ? { gapBefore: chunk.gapBefore } : {}),
      });
    }
    return {
      chunks,
      next: this.total,
      lossy: from < this.earliest,
    };
  }
}

/** 拉取泵写入目标 */
export interface JobOutputSink {
  /** 写入一个块 */
  append(text: string, options?: IdeCordisJobAppendOptions): void;
  /** 记录某个源的落盘路径 */
  spill(index: number, path: string | undefined): void;
}

/** 拉取泵句柄 */
export interface JobOutputPump {
  /** 最后一次排空后 resolve */
  done: Promise<void>;
}

/**
 * 启动拉取泵：按节拍排空所有源，结束信号到达后再排空一次
 *
 * @param params.sources 输出源数组
 * @param params.sink 写入目标
 * @param params.pollMs 轮询间隔
 * @param params.until 结束信号（生产方结算或注册表结算）
 * @returns 泵句柄
 */
export function startOutputPump(params: {
  sources: readonly IdeCordisJobOutputSource[];
  sink: JobOutputSink;
  pollMs: number;
  until: Promise<unknown>;
}): JobOutputPump {
  const { sources, sink, pollMs, until } = params;
  if (!Number.isFinite(pollMs) || pollMs <= 0) {
    throw new Error(`invalid pump pollMs: expected a positive finite number of milliseconds, got ${JSON.stringify(pollMs)}`);
  }
  const states = sources.map((source) => ({ source, cursor: 0 }));
  /** 排空一轮 */
  const drain = (): void => {
    for (const [index, state] of states.entries()) {
      const read = state.source.read(state.cursor);
      state.cursor = read.nextOffset;
      sink.spill(index, read.spillPath);
      if (read.text.length === 0) {
        continue;
      }
      if (state.source.channel === undefined && !read.lossy) {
        sink.append(read.text);
      } else {
        sink.append(read.text, {
          ...(state.source.channel !== undefined ? { channel: state.source.channel } : {}),
          ...(read.lossy ? { gapBefore: true as const } : {}),
        });
      }
    }
  };
  const done = (async () => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let wake: (() => void) | undefined;
    /** 结束泵循环 */
    const finish = (): void => {
      settled = true;
      if (timer !== undefined) {
        clearTimeout(timer);
      }
      wake?.();
    };
    void until.then(finish, finish);
    while (!settled) {
      drain();
      await new Promise<void>((resolve) => {
        wake = resolve;
        timer = setTimeout(resolve, pollMs);
      });
      wake = undefined;
      timer = undefined;
    }
    drain();
  })();
  return { done };
}
