/**
 * TTS 流式播放队列
 *
 * 口径：片段严格串行；全量保留不丢句（句级文本开销可忽略，慢消费只表现为缓冲增长）；
 * 新流清空旧流与既有播放；支持跳过、清空、让位与恢复；单段失败回退非流式路径且不阻断后续。
 */

import type { TtsEntryId } from '../../../../../shared/ide/voiceTtsSettings';
import type { TtsSegmentOptions } from './systemTtsHost';
import {
  normalizeDuckGain,
  runPlaybackFallback,
  stopPlaybackSink,
} from './streamingPlaybackQueueSupport';

/** 播放宿主（可注入，生产使用系统朗读宿主） */
export interface PlaybackSink {
  /** 朗读一段文本，播放完成或失败后结算 */
  speak(text: string, options?: TtsSegmentOptions): Promise<void>;
  /** 停止当前播放并清空宿主队列 */
  stop(): void;
  /** 降低/恢复当前播放增益（不打断当前段） */
  setGain?(gain: number): void | Promise<void>;
}
/** 播放队列依赖 */
export interface StreamingPlaybackQueueDeps {
  /** 播放宿主 */
  sink: PlaybackSink;
  /** 默认朗读入口 */
  entry?: TtsEntryId;
  /** 单段失败回退（非流式路径） */
  fallback?: (text: string) => Promise<void> | void;
  /**
   * 预合成下一段（可选）：播放当前段期间后台准备下一段音频，
   * 消除在线引擎「等下一个语音生成」造成的段间静默。
   */
  prepare?: (text: string, options?: TtsSegmentOptions) => Promise<void>;
}
/** 开始流参数 */
export interface BeginQueueOptions {
  /** 调用入口（缺省沿用构造参数） */
  entry?: TtsEntryId;
}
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
  /** 预合成下一段（可选） */
  #prepare: ((text: string, options?: TtsSegmentOptions) => Promise<void>) | undefined;
  /** 已发出的预合成任务（按文本去重，避免同一段重复预取） */
  #preparing = new Map<string, Promise<void>>();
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
  /** 当前应用增益 */
  #gain = 1;
  /** 输入是否已结束 */
  #inputClosed = false;
  /** 失败片段数 */
  #failed = 0;
  /** 排空完成器 */
  #done: { promise: Promise<void>; resolve: () => void } | null = null;
  constructor(deps: StreamingPlaybackQueueDeps) {
    this.#sink = deps.sink;
    this.#defaultEntry = deps.entry ?? 'readAloud';
    this.#entry = this.#defaultEntry;
    this.#fallback = deps.fallback;
    this.#prepare = deps.prepare;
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
      stopPlaybackSink(this.#sink);
    }
    this.#entry = options.entry ?? this.#defaultEntry;
    this.#generation += 1;
    this.#pending = [];
    this.#current = null;
    this.#cancelCurrent = false;
    // info 新流从正常音量开始，避免沿用上一轮的避让增益
    if (this.#ducked) {
      this.#applyGain(1);
    }
    this.#ducked = false;
    this.#inputClosed = false;
    this.#failed = 0;
    this.#resetDone();
  }
  /** 追加就绪片段（全量保留，不丢弃） */
  enqueue(segments: string[]): void {
    if (segments.length === 0) {
      return;
    }
    for (const segment of segments) {
      this.#pending.push(segment);
    }
    // info 每次入队都预取队首：空闲时缩短首声；播放中则让新到达的下一段立即开始合成，
    // info 使当前段播放结束时下一段音频已就绪（在线引擎段间静默的根因）
    this.#prefetchHead();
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
    if (this.#ducked) {
      this.#applyGain(1);
    }
    this.#ducked = false;
    this.#inputClosed = false;
    stopPlaybackSink(this.#sink);
    this.#resolveDone();
  }
  /** 跳过当前段，继续播放后续片段 */
  skip(): void {
    if (!this.#current) {
      return;
    }
    this.#cancelCurrent = true;
    stopPlaybackSink(this.#sink);
  }
  /** 让位：降低播放增益，当前段继续播放（不重播） */
  duck(gain?: number): void {
    this.#ducked = true;
    this.#applyGain(normalizeDuckGain(gain));
  }
  /** 恢复播放增益 */
  unduck(): void {
    this.#ducked = false;
    this.#applyGain(1);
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
    if (this.#drainToken) {
      return;
    }
    const token: object = {};
    this.#drainToken = token;
    void this.#runDrain(token, this.#generation);
  }
  /** 串行播放待播片段 */
  async #runDrain(token: object, generation: number): Promise<void> {
    try {
      while (generation === this.#generation) {
        const text = this.#pending.shift();
        if (!text) {
          break;
        }
        this.#current = text;
        this.#cancelCurrent = false;
        // info 双缓冲关键点：开始播放当前段的同时，后台合成下一段，
        // info 使下一段在播放结束时已就绪，消除在线引擎段间「等合成」的静默
        this.#prefetchHead();
        try {
          await this.#sink.speak(text, { entry: this.#entry, awaitCompletion: true });
        } catch {
          if (generation === this.#generation && !this.#cancelCurrent) {
            this.#failed += 1;
            await runPlaybackFallback(this.#fallback, text);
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
        if (generation === this.#generation) {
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

  /** 预合成队首片段（去重；失败静默，播放时仍有正常合成兜底） */
  #prefetchHead(): void {
    const prepare = this.#prepare;
    if (!prepare) {
      return;
    }
    const head = this.#pending[0];
    // info 正在播放的片段无需再预取，避免重复合成当前段
    if (!head || head === this.#current || this.#preparing.has(head)) {
      return;
    }
    const task = prepare(head, { entry: this.#entry, awaitCompletion: true })
      .catch(() => undefined)
      .finally(() => {
        if (this.#preparing.get(head) === task) {
          this.#preparing.delete(head);
        }
      });
    this.#preparing.set(head, task);
  }
  /** 应用播放增益（宿主不支持时保持原音量） */
  #applyGain(gain: number): void {
    if (this.#gain === gain) {
      return;
    }
    this.#gain = gain;
    try {
      void this.#sink.setGain?.(gain);
    } catch {
      // info 增益调整失败不阻断播放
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
