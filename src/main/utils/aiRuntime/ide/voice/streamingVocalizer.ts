/**
 * TTS 流式朗读器
 *
 * 口径：
 * - 增量文本经切分器即时入队，首段就绪即开始播放，不等全文合成；
 * - 播放顺序由流式播放队列保证，片段严格串行；
 * - 新流开始时清空旧流与既有播放，避免两路语音叠加；
 * - 生成停顿（工具调用、思考块）时提前排空，避免长静默；
 * - 与系统朗读宿主、远端引擎及本地模型分片合成共用同一播放链路。
 */

import type { TtsEntryId } from '../../../../../shared/ide/voiceTtsSettings';
import { systemTtsHost } from './systemTtsHost';
import type { TtsSegmentOptions } from './systemTtsHost';
import { SpeakableStream } from './streamingSpeakable';
import {
  StreamingPlaybackQueue,
  type BeginQueueOptions,
  type PlaybackSink,
} from './streamingPlaybackQueue';

/** 流式朗读器依赖 */
export interface StreamingVocalizerDeps {
  /** 播放宿主 */
  sink: PlaybackSink;
  /** 默认朗读入口 */
  entry?: TtsEntryId;
  /** 单段失败回退（非流式路径） */
  fallback?: (text: string) => Promise<void> | void;
  /** 预合成下一段（消除在线引擎段间等待） */
  prepare?: (text: string, options?: TtsSegmentOptions) => Promise<void>;
  /** 生成停顿后的排空时间（毫秒） */
  idleFlushMs?: number;
}

/** 开始流参数 */
export type BeginStreamOptions = BeginQueueOptions;

/** 默认停顿排空时间 */
const DEFAULT_IDLE_FLUSH_MS = 1000;

/**
 * 流式朗读器
 *
 * 负责把增量文本切分为就绪片段并交给播放队列；
 * 播放、取消、让位与背压均由队列承担。
 */
export class StreamingVocalizer {
  /** 播放队列 */
  #queue: StreamingPlaybackQueue;
  /** 停顿排空时间 */
  #idleFlushMs: number;
  /** 当前切分器 */
  #speakable: SpeakableStream | null = null;
  /** 停顿排空定时器 */
  #idleTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(deps: StreamingVocalizerDeps) {
    this.#queue = new StreamingPlaybackQueue(deps);
    this.#idleFlushMs = deps.idleFlushMs ?? DEFAULT_IDLE_FLUSH_MS;
  }

  /** 失败片段数 */
  get failedSegments(): number {
    return this.#queue.failedSegments;
  }

  /** 待播片段数 */
  get pendingCount(): number {
    return this.#queue.pendingCount;
  }

  /** 是否仍有语音待播或播放中 */
  isSpeaking(): boolean {
    return this.#queue.isSpeaking() || this.#speakable !== null;
  }

  /** 开始新流（旧流与既有播放立即让位） */
  begin(options: BeginStreamOptions = {}): void {
    this.#clearIdle();
    this.#queue.begin(options);
    this.#speakable = new SpeakableStream();
  }

  /** 流入一段增量文本（未开始时自动开启新流） */
  push(text: string): void {
    if (!text) {
      return;
    }
    if (!this.#speakable) {
      this.begin();
    }
    const speakable = this.#speakable;
    if (!speakable) {
      return;
    }
    this.#queue.enqueue(speakable.push(text));
    this.#armIdle(speakable);
  }

  /** 结束输入并排空剩余文本，返回全部播完的 Promise */
  flush(): Promise<void> {
    this.#clearIdle();
    const speakable = this.#speakable;
    this.#speakable = null;
    if (speakable) {
      this.#queue.enqueue(speakable.flush());
    }
    return this.#queue.seal();
  }

  /** 清空当前流、待播片段并停止播放 */
  clear(): void {
    this.#clearIdle();
    this.#speakable = null;
    this.#queue.clear();
  }

  /** 跳过当前段，继续播放后续片段 */
  skip(): void {
    this.#queue.skip();
  }

  /** 让位：降低输出增益，当前段继续播放（不重播） */
  duck(gain?: number): void {
    this.#queue.duck(gain);
  }

  /** 恢复播放 */
  unduck(): void {
    this.#queue.unduck();
  }

  /** 等待当前流全部播完 */
  idle(): Promise<void> {
    return this.#queue.idle();
  }

  /** 生成停顿后提前排空缓冲 */
  #armIdle(speakable: SpeakableStream): void {
    this.#clearIdle();
    const timer = setTimeout(() => {
      this.#idleTimer = null;
      if (this.#speakable !== speakable) {
        return;
      }
      this.#queue.enqueue(speakable.flushIdle());
    }, this.#idleFlushMs);
    (timer as { unref?: () => void }).unref?.();
    this.#idleTimer = timer;
  }

  /** 清除停顿定时器 */
  #clearIdle(): void {
    if (this.#idleTimer === null) {
      return;
    }
    clearTimeout(this.#idleTimer);
    this.#idleTimer = null;
  }
}

/** 系统朗读宿主适配器 */
const systemSink: PlaybackSink = {
  speak: (text, options) => systemTtsHost.speak(text, 0, options),
  stop: () => systemTtsHost.stop(),
  setGain: (gain) => {
    void systemTtsHost.setGain(gain);
  },
};

/** 进程级流式朗读器（朗读入口共用） */
export const streamingVocalizer = new StreamingVocalizer({
  sink: systemSink,
  entry: 'readAloud',
  fallback: (text) => systemTtsHost.speak(text, 0, { entry: 'readAloud' }),
  // info 双缓冲：播放当前段期间预合成下一段，消除在线引擎段间「等合成」静默
  // info 宿主未提供预取能力（如测试替身/旧宿主）时直接跳过，播放仍走正常合成路径
  prepare: (text, options) =>
    typeof systemTtsHost.prepare === 'function'
      ? systemTtsHost.prepare(text, options)
      : Promise.resolve(),
});
