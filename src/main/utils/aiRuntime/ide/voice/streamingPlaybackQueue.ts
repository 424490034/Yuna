/**
 * TTS 流式播放队列
 *
 * 口径：片段严格串行；新流清空旧流与既有播放；支持跳过、清空、让位与恢复；
 * 待播片段有上限，超限丢弃最旧片段；单段失败回退非流式路径且不阻断后续。
 */

import type { TtsEntryId } from '../../../../../shared/ide/voiceTtsSettings';
import type { TtsSegmentOptions } from './systemTtsHost';

/** 播放宿主（可注入，生产使用系统朗读宿主） */
export interface PlaybackSink {
  /** 朗读一段文本，播放完成或失败后结算 */
  speak(text: string, options?: TtsSegmentOptions): Promise<void>;
  /** 停止当前播放并清空宿主队列 */
  stop(): void;
}
/** 播放队列依赖 */
export interface StreamingPlaybackQueueDeps {
  /** 播放宿主 */
  sink: PlaybackSink;
  /** 默认朗读入口 */
  entry?: TtsEntryId;
  /** 单段失败回退（非流式路径） */
  fallback?: (text: string) => Promise<void> | void;
  /** 待播片段上限 */
  maxPendingSegments?: number;
}
/** 开始流参数 */
export interface BeginQueueOptions {
  /** 调用入口（缺省沿用构造参数） */
  entry?: TtsEntryId;
}
/** 默认待播片段上限 */
const DEFAULT_MAX_PENDING = 24;

/** 流式播放队列：同一时刻只保留一路语音 */
export class StreamingPlaybackQueue {
  /** 播放宿主 */
  #sink: PlaybackSink;
  /** 默认入口 */
  #defaultEntry: TtsEntryId;
  /** 当前入口 */
  #entry: TtsEntryId;
  /** 单段失败回退 */
  #fallback: ((text: string) => Promise<void> | void) | undefined;
  /** 待播片段上限 */
  #maxPending: number;
  /** 待播片段队列 */
  #pending: string[] = [];
  /** 当前播放段 */
  #current: string | null = null;
  /** 排空任务令牌（换流时使旧任务失效） */
  #drainToken: object | null = null;
  /** 流代次（换流/清空时递增） */
  #generation = 0;
  /** 当前段是否被主动中断 */
  #cancelCurrent = false;
  /** 是否处于让位状态 */
  #ducked = false;
  /** 输入是否已结束 */
  #inputClosed = false;
  /** 因背压丢弃的片段数 */
  #dropped = 0;
  /** 失败片段数 */
  #failed = 0;
  /** 排空完成器 */
  #done: { promise: Promise<void>; resolve: () => void } | null = null;
  constructor(deps: StreamingPlaybackQueueDeps) {
    this.#sink = deps.sink;
    this.#defaultEntry = deps.entry ?? 'readAloud';
    this.#entry = this.#defaultEntry;
    this.#fallback = deps.fallback;
    this.#maxPending = deps.maxPendingSegments ?? DEFAULT_MAX_PENDING;
  }
  /** 背压丢弃片段数 */
  get droppedSegments(): number {
    return this.#dropped;
  }
  /** 失败片段数 */
  get failedSegments(): number {
    return this.#failed;
  }
  /** 待播片段数 */
  get pendingCount(): number {
    return this.#pending.length;
  }
  /** 是否仍有语音待播或播放中 */
  isSpeaking(): boolean {
    return this.#drainToken !== null || this.#pending.length > 0;
  }
  /** 开始新流（旧流与既有播放立即让位） */
  begin(options: BeginQueueOptions = {}): void {
    if (this.#isActive()) {
      this.clear();
    } else {
      // info 即使本队列空闲也可能有手动朗读在播，新流必须抢占全局播放
      this.#sink.stop();
    }
    this.#entry = options.entry ?? this.#defaultEntry;
    this.#generation += 1;
    this.#pending = [];
    this.#current = null;
    this.#cancelCurrent = false;
    this.#ducked = false;
    this.#inputClosed = false;
    this.#dropped = 0;
    this.#failed = 0;
    this.#resetDone();
  }
  /** 追加就绪片段并按上限丢弃最旧片段 */
  enqueue(segments: string[]): void {
    if (segments.length === 0) {
      return;
    }
    for (const segment of segments) {
      this.#pending.push(segment);
    }
    while (this.#pending.length > this.#maxPending) {
      this.#pending.shift();
      this.#dropped += 1;
    }
    this.#drain();
  }
  /** 标记输入结束，返回全部播完的 Promise */
  seal(): Promise<void> {
    this.#inputClosed = true;
    this.#drain();
    if (!this.#drainToken && this.#pending.length === 0) {
      this.#resolveDone();
    }
    return this.#done?.promise ?? Promise.resolve();
  }
  /** 清空待播片段并停止播放 */
  clear(): void {
    this.#generation += 1;
    this.#drainToken = null;
    this.#pending = [];
    this.#current = null;
    this.#cancelCurrent = true;
    this.#ducked = false;
    this.#inputClosed = false;
    this.#sink.stop();
    this.#resolveDone();
  }
  /** 跳过当前段，继续播放后续片段 */
  skip(): void {
    if (!this.#current) {
      return;
    }
    this.#cancelCurrent = true;
    this.#sink.stop();
  }
  /** 让位：停止当前段并放回队首，恢复后重播 */
  duck(): void {
    this.#ducked = true;
    const current = this.#current;
    if (!current) {
      return;
    }
    this.#cancelCurrent = true;
    this.#sink.stop();
    this.#pending.unshift(current);
    this.#current = null;
  }
  /** 恢复播放 */
  unduck(): void {
    this.#ducked = false;
    this.#drain();
  }
  /** 等待当前流全部播完 */
  idle(): Promise<void> {
    return this.#done?.promise ?? Promise.resolve();
  }
  /** 是否已有活动流或播放任务 */
  #isActive(): boolean {
    return this.#drainToken !== null || this.#pending.length > 0;
  }
  /** 启动排空任务（串行播放） */
  #drain(): void {
    if (this.#drainToken || this.#ducked) {
      return;
    }
    const token: object = {};
    this.#drainToken = token;
    void this.#runDrain(token, this.#generation);
  }
  /** 串行播放待播片段 */
  async #runDrain(token: object, generation: number): Promise<void> {
    try {
      while (generation === this.#generation && !this.#ducked) {
        const text = this.#pending.shift();
        if (!text) {
          break;
        }
        this.#current = text;
        this.#cancelCurrent = false;
        try {
          await this.#sink.speak(text, { entry: this.#entry, awaitCompletion: true });
        } catch {
          if (generation === this.#generation && !this.#cancelCurrent) {
            this.#failed += 1;
            await this.#runFallback(text);
          }
        } finally {
          if (this.#current === text) {
            this.#current = null;
          }
        }
      }
    } finally {
      if (this.#drainToken === token) {
        this.#drainToken = null;
        if (generation === this.#generation && !this.#ducked) {
          if (this.#pending.length === 0) {
            if (this.#inputClosed) {
              this.#resolveDone();
            }
          } else {
            this.#drain();
          }
        }
      }
    }
  }
  /** 单段失败回退非流式路径 */
  async #runFallback(text: string): Promise<void> {
    if (!this.#fallback) {
      return;
    }
    try {
      await this.#fallback(text);
    } catch {
      // info 回退失败不再重试，避免阻塞后续片段
    }
  }
  /** 重建排空完成器 */
  #resetDone(): void {
    let resolve: () => void = () => undefined;
    const promise = new Promise<void>((done) => {
      resolve = done;
    });
    this.#done = { promise, resolve };
  }
  /** 结算排空完成器 */
  #resolveDone(): void {
    const done = this.#done;
    this.#done = null;
    done?.resolve();
  }
}
