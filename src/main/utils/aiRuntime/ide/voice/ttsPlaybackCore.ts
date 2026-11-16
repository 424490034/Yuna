/**
 * TTS 流式播放队列
 *
 * 口径：
 * - 播放严格串行（同一时刻只有一段在播），后到片段排队；
 * - 支持优先级插队（用户主动请求优先于后台播报）；
 * - 支持中断（停止当前并清空）与跳过（丢弃当前继续下一段）。
 */

import type { TtsEntryId } from '../../../../../shared/ide/voiceTtsSettings';

/** 播放片段 */
export interface SpeechSegment {
  /** 片段 id */
  id: string;
  /** 文本 */
  text: string;
  /** 优先级（数值越大越先播，缺省 0） */
  priority?: number;
  /** 传输参数（调用入口 / 等待完成 / 会话标识；语音参数由入口 profile 决定） */
  options?: {
    entry?: TtsEntryId;
    awaitCompletion?: boolean;
    sessionId?: string;
  };
}

/** 播放队列 */
export interface TtsPlaybackQueue {
  /** 入队 */
  enqueue(segment: SpeechSegment): void;
  /** 取出下一段（无内容返回 undefined） */
  dequeue(): SpeechSegment | undefined;
  /** 当前是否在播 */
  readonly playing: boolean;
  /** 开始播放（标记占用） */
  begin(): void;
  /** 结束播放（释放占用） */
  end(): void;
  /** 跳过当前片段（释放占用，不重播） */
  skip(): void;
  /** 中断并清空 */
  stop(): void;
  /** 仅保留满足条件的待播片段，返回被丢弃片段 */
  retain(predicate: (segment: SpeechSegment) => boolean): SpeechSegment[];
  /** 待播队列快照（按播放顺序） */
  pending(): SpeechSegment[];
  /** 已播片段数 */
  readonly playedCount: number;
}

/**
 * 创建 TTS 播放队列
 *
 * @returns 播放队列实例
 */
export function createTtsPlaybackQueue(): TtsPlaybackQueue {
  const pending: SpeechSegment[] = [];
  let playing = false;
  let played = 0;

  /** 按优先级稳定排序（同优先级保持到达顺序） */
  const sorted = (): SpeechSegment[] =>
    [...pending].sort((left, right) => (right.priority ?? 0) - (left.priority ?? 0));

  const queue: TtsPlaybackQueue = {
    /** 入队 */
    enqueue(segment: SpeechSegment): void {
      pending.push(segment);
    },
    /** 取出下一段 */
    dequeue(): SpeechSegment | undefined {
      const ordered = sorted();
      const next = ordered[0];
      if (!next) {
        return undefined;
      }
      const index = pending.indexOf(next);
      if (index >= 0) {
        pending.splice(index, 1);
      }
      played += 1;
      return next;
    },
    /** 当前是否在播 */
    get playing(): boolean {
      return playing;
    },
    /** 开始播放 */
    begin(): void {
      playing = true;
    },
    /** 结束播放 */
    end(): void {
      playing = false;
    },
    /** 跳过当前片段 */
    skip(): void {
      playing = false;
    },
    /** 中断并清空 */
    stop(): void {
      playing = false;
      pending.length = 0;
    },
    /** 仅保留满足条件的待播片段 */
    retain(predicate: (segment: SpeechSegment) => boolean): SpeechSegment[] {
      const kept: SpeechSegment[] = [];
      const dropped: SpeechSegment[] = [];
      for (const segment of pending) {
        (predicate(segment) ? kept : dropped).push(segment);
      }
      pending.length = 0;
      pending.push(...kept);
      return dropped;
    },
    /** 待播队列快照 */
    pending(): SpeechSegment[] {
      return sorted();
    },
    /** 已播片段数 */
    get playedCount(): number {
      return played;
    },
  };
  return queue;
}
