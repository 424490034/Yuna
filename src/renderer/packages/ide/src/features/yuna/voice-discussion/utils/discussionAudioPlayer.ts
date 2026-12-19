/**
 * 语音讨论 TTS 播放核心：tts-frame 帧重组 → 解码 → Web Audio 链式无缝调度播放；
 * epoch 拒线（推帧与解码完成双校验）丢弃旧世代帧；解码连败 2 次粘滞降级 <audio> 元素队列（discussionAudioFallback）；
 * stopAll / interrupted 清队；AudioContext 惰性创建，dispose 时 stop + close 清理。
 */

import type { DiscussionEvent } from '../../../../../../../../shared/ide/discussionSettings';
import { DiscussionAudioFallback } from './discussionAudioFallback';
import { createResamplerState, resampleLinear } from './linearResampler';
import { ECHO_REF_FRAME_SAMPLES, ECHO_SAMPLE_RATE } from './echoGate';

/** tts-frame 事件形状 */
type TtsFrameEvent = Extract<DiscussionEvent, { type: 'tts-frame' }>;

/** 播放核心回调（状态上抛给 hook 渲染） */
export interface DiscussionAudioPlayerCallbacks {
  /** 是否播放中变化 */
  onSpeakingChange: (speaking: boolean) => void;
  /** 已播到的句子 id 变化 */
  onProgressSentence: (sentenceId: number) => void;
}

/** 单句帧缓冲（按 epoch+sentenceId 分组，final 帧到达才算完整） */
interface SentenceBuffer {
  /** 世代 */
  epoch: number;
  /** 句 id */
  sentenceId: number;
  /** 已收帧（seq → 帧） */
  frames: Map<number, TtsFrameEvent>;
  /** final 帧声明的尾 seq（-1 表示未收到） */
  finalSeq: number;
}

/** 播放参考（含 16k 重采样副本，供回声门控按延迟切片） */
interface PlaybackRef {
  /** 起播时刻（AudioContext 时钟） */
  startAt: number;
  /** 结束时刻（AudioContext 时钟） */
  endAt: number;
  /** 16k 重采样副本（参考帧切片来源） */
  samples16k: Float32Array;
}

/** base64 列表按 seq 顺序拼接为单一二进制（多帧整句解码输入） */
function joinBase64Frames(base64List: string[]): ArrayBuffer {
  const parts = base64List.map((base64) => {
    const binary = window.atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  });
  const merged = new Uint8Array(parts.reduce((sum, part) => sum + part.byteLength, 0));
  let offset = 0;
  for (const part of parts) {
    merged.set(part, offset);
    offset += part.byteLength;
  }
  return merged.buffer as ArrayBuffer;
}

/** 语音讨论 TTS 播放核心（与 React 渲染解耦，状态经回调上抛） */
export class DiscussionAudioPlayer {
  /** 状态回调 */
  private readonly callbacks: DiscussionAudioPlayerCallbacks;
  /** audio 降级播放器（连败 2 次后接管） */
  private readonly fallback: DiscussionAudioFallback;
  /** AudioContext（首次解码时惰性创建） */
  private ctx: AudioContext | null = null;
  /** 当前打断世代 */
  private epoch = 0;
  /** 停止代际（stopAll 自增；旧代际解码结果到站即弃） */
  private generation = 0;
  /** 未收尾句缓冲（key = epoch:sentenceId） */
  private readonly pending = new Map<string, SentenceBuffer>();
  /** 下一句允许的最早开始时间（上一句理论结束） */
  private prevEnd = 0;
  /** 已调度的 Web Audio 源集合（stopAll 遍历停止） */
  private readonly webSources = new Set<AudioBufferSourceNode>();

  /** 播放参考表（source → 播放缓冲 + 起播/结束时刻 + 16k 副本，getRefFrame 按延迟切片） */
  private readonly playRefs = new Map<AudioBufferSourceNode, PlaybackRef>();
  /** decodeAudioData 连败计数 */
  private decodeFailCount = 0;
  /** 粘滞降级标记（降级后不再回到 Web Audio） */
  private degraded = false;
  /** 挂起中的解码数量（排队期间 speaking 保持 true） */
  private decodingCount = 0;
  /** 卸载标记（迟到回调不再触碰状态） */
  private disposed = false;

  constructor(callbacks: DiscussionAudioPlayerCallbacks) {
    this.callbacks = callbacks;
    this.fallback = new DiscussionAudioFallback({
      onSpeakingChange: () => this.refreshSpeaking(),
      onProgressSentence: callbacks.onProgressSentence,
      hasWebSources: () => this.webSources.size > 0,
      isEntryStale: (generation, epoch) => generation !== this.generation || epoch < this.epoch,
    });
  }

  /** 当前是否仍有播放链路（含解码/排队/降级） */
  isActive(): boolean {
    return this.webSources.size > 0 || this.fallback.isBusy() || this.decodingCount > 0;
  }

  /** 当前是否真的在出声（Web Audio 命中播放窗口或降级队列播放中） */
  isAudible(): boolean {
    if (this.fallback.isBusy()) {
      return true;
    }
    const ctx = this.ctx;
    if (!ctx) {
      return false;
    }
    const now = ctx.currentTime;
    for (const entry of this.playRefs.values()) {
      if (now >= entry.startAt && now <= entry.endAt) {
        return true;
      }
    }
    return false;
  }

  /** 刷新 speaking（任一链路仍 busy 则 true） */
  private refreshSpeaking(): void {
    this.callbacks.onSpeakingChange(this.isActive());
  }

  /** 句子转投 audio 降级队列（逐帧一条，顺序播放即还原多帧整句） */
  private enqueueAudio(buf: SentenceBuffer, generation: number): void {
    // info 入队前世代复核（与解码完成复核同口径的竞态窗口）
    if (buf.epoch < this.epoch) {
      return;
    }
    const entries: { url: string; sentenceId: number }[] = [];
    for (let i = 0; i <= buf.finalSeq; i += 1) {
      const item = buf.frames.get(i);
      if (!item) {
        return;
      }
      entries.push({ url: `data:${item.mime};base64,${item.audio}`, sentenceId: buf.sentenceId });
    }
    this.fallback.enqueue(entries, generation, buf.epoch);
  }

  /** 调度 Web Audio 播放：start 时间取 max(当前 + 0.02, 上一句理论结束)，句间缝隙 ≤50ms */
  private scheduleWebAudio(ctx: AudioContext, buffer: AudioBuffer, sentenceId: number): void {
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    const startAt = Math.max(ctx.currentTime + 0.02, this.prevEnd);
    this.prevEnd = startAt + buffer.duration;
    source.onended = () => {
      this.webSources.delete(source);
      this.playRefs.delete(source);
      this.fallback.tryPlay();
      this.refreshSpeaking();
    };
    this.webSources.add(source);
    // info 预重采样到 16k：参考帧切片与采音帧同频同长，NLMS 才能有效消除
    const channel = buffer.getChannelData(0);
    const ratio = buffer.sampleRate / ECHO_SAMPLE_RATE;
    const samples16k = ratio === 1 ? channel.slice() : resampleLinear(channel, createResamplerState(), ratio);
    this.playRefs.set(source, { startAt, endAt: startAt + buffer.duration, samples16k });
    this.callbacks.onProgressSentence(sentenceId);
    this.refreshSpeaking();
    source.start(startAt);
  }

  /**
   * 取“当前时刻往前 delayMs、时长 64ms”的扬声器参考帧（16k f32 定长）；
   * 无播放/该时刻无播放内容回 null（采音链退化为无参考门控）
   */
  getRefFrame(delayMs = 0): Float32Array | null {
    const ctx = this.ctx;
    if (!ctx || this.playRefs.size === 0) {
      return null;
    }
    // info 参考窗口结束于（当前 - 延迟）；窗口起点再往前一个采音帧长
    const frameEndAt = ctx.currentTime - Math.max(0, delayMs) / 1000;
    let active: PlaybackRef | null = null;
    for (const entry of this.playRefs.values()) {
      if (frameEndAt >= entry.startAt && frameEndAt <= entry.endAt) {
        active = entry;
        break;
      }
    }
    if (!active) {
      return null;
    }
    const endSample = Math.round((frameEndAt - active.startAt) * ECHO_SAMPLE_RATE);
    const startSample = endSample - ECHO_REF_FRAME_SAMPLES;
    const out = new Float32Array(ECHO_REF_FRAME_SAMPLES);
    const sourceStart = Math.max(0, startSample);
    const sourceEnd = Math.min(active.samples16k.length, endSample);
    if (sourceEnd <= sourceStart) {
      return null;
    }
    // info 窗口起点早于句首时前补零，句尾不足时后补零，保持定长窗口
    out.set(active.samples16k.subarray(sourceStart, sourceEnd), sourceStart - startSample);
    return out;
  }

  /** 解码整句（多帧按 seq 顺序拼接字节）并调度 */
  private startDecode(buf: SentenceBuffer, generation: number): void {
    const ctx = this.ctx ?? new AudioContext();
    this.ctx = ctx;
    // info 多帧音频按 seq 顺序拼接
    const base64List: string[] = [];
    for (let i = 0; i <= buf.finalSeq; i += 1) {
      const item = buf.frames.get(i);
      if (!item) {
        return;
      }
      base64List.push(item.audio);
    }
    this.decodingCount += 1;
    this.refreshSpeaking();
    ctx.decodeAudioData(joinBase64Frames(base64List)).then(
      (buffer) => {
        this.decodingCount = Math.max(0, this.decodingCount - 1);
        // info 竞态窗口复核：解码期间 stopAll / 世代推进则丢弃
        if (this.disposed || generation !== this.generation || buf.epoch < this.epoch) {
          this.refreshSpeaking();
          return;
        }
        // info 解码成功重置连败计数（粘滞降级仅由连续失败触发）
        this.decodeFailCount = 0;
        this.scheduleWebAudio(ctx, buffer, buf.sentenceId);
      },
      () => {
        this.decodingCount = Math.max(0, this.decodingCount - 1);
        // info 竞态窗口复核：解码期间 stopAll / 世代推进的迟到失败不计连败，防伪触发粘滞降级
        if (this.disposed || generation !== this.generation || buf.epoch < this.epoch) {
          this.refreshSpeaking();
          return;
        }
        // info 连败计数推进；连败 2 次进入粘滞降级，当前句仍持有 base64 转 audio 队列补播
        this.decodeFailCount += 1;
        this.degraded = this.degraded || this.decodeFailCount >= 2;
        if (this.degraded) {
          this.enqueueAudio(buf, generation);
        } else {
          this.refreshSpeaking();
        }
      },
    );
  }

  /** 句收尾：帧完整性校验 → 世代复核 → 走解码或降级路径 */
  private finalizeSentence(buf: SentenceBuffer): void {
    // info 帧完整性：帧数与 final 声明一致且 seq 连续覆盖 0..finalSeq（缺尾/多帧丢弃整句）
    let complete = buf.frames.size === buf.finalSeq + 1;
    for (let i = 0; complete && i <= buf.finalSeq; i += 1) {
      complete = buf.frames.has(i);
    }
    if (!complete) {
      console.warn(`[voice-discussion] sentence ${buf.sentenceId} frames incomplete: ${buf.frames.size}/${buf.finalSeq + 1}`);
      return;
    }
    // info 收尾时刻世代可能已推进
    if (buf.epoch < this.epoch) {
      return;
    }
    const generation = this.generation;
    if (this.degraded) {
      this.enqueueAudio(buf, generation);
      return;
    }
    this.startDecode(buf, generation);
  }

  /** 推入一帧（SSE tts-frame 事件） */
  pushFrame(evt: TtsFrameEvent): void {
    // epoch 拒线：旧世代帧直接丢弃
    if (evt.epoch < this.epoch) {
      return;
    }
    // info 无缓冲则建句缓冲（key = epoch:sentenceId）
    const key = `${evt.epoch}:${evt.sentenceId}`;
    const buf = this.pending.get(key) ?? { epoch: evt.epoch, sentenceId: evt.sentenceId, frames: new Map<number, TtsFrameEvent>(), finalSeq: -1 };
    this.pending.set(key, buf);
    buf.frames.set(evt.seq, evt);
    if (evt.final) {
      buf.finalSeq = evt.seq;
      this.pending.delete(key);
      this.finalizeSentence(buf);
    }
  }

  /** 更新世代（低于 currentEpoch 的帧丢弃） */
  setEpoch(epoch: number): void {
    this.epoch = epoch;
  }

  /** 立即停止并清空（interrupted / 会话结束） */
  stopAll(): void {
    this.generation += 1;
    for (const source of this.webSources) {
      source.onended = null;
      try {
        source.stop();
      } catch {
        // info 已停止的源 stop 抛错忽略
      }
    }
    this.webSources.clear();
    this.playRefs.clear();
    this.pending.clear();
    this.decodingCount = 0;
    this.prevEnd = 0;
    this.fallback.clear();
    // info 进度句归零：避免新开/恢复会话时沿用上一会话的 AI 气泡高亮
    this.callbacks.onProgressSentence(-1);
    this.callbacks.onSpeakingChange(false);
  }

  /** 卸载清理：stopAll + close AudioContext */
  dispose(): void {
    this.disposed = true;
    this.stopAll();
    const ctx = this.ctx;
    this.ctx = null;
    if (ctx) {
      // info close 可能返回 undefined（替身/异常环境），统一包一层 Promise
      void Promise.resolve(ctx.close()).catch(() => undefined);
    }
  }
}
