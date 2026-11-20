/**
 * 语音讨论 TTS 播放核心：tts-frame 帧重组 → 解码 → Web Audio 链式无缝调度播放；
 * epoch 拒线（推帧与解码完成双校验）丢弃旧世代帧；解码连败 2 次粘滞降级 <audio> 元素队列（discussionAudioFallback）；
 * stopAll / interrupted 清队；AudioContext 惰性创建，dispose 时 stop + close 清理。
 */

import type { DiscussionEvent } from '../../../../../../../../shared/ide/discussionSettings';
import { DiscussionAudioFallback } from './discussionAudioFallback';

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

/** 采音帧长（样本数；与 voice-discussion/audioResampler 聚帧一致，参考帧按此长度切片） */
const REF_FRAME_SAMPLES = 1024;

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

  /** 播放参考表（source → AudioBuffer + 起播/结束时刻，getRefFrame 按当前时刻选播放中句切片） */
  private readonly playRefs = new Map<AudioBufferSourceNode, { buffer: AudioBuffer; startAt: number; endAt: number }>();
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

  /** 刷新 speaking（任一链路仍 busy 则 true） */
  private refreshSpeaking(): void {
    const busy = this.webSources.size > 0 || this.fallback.isBusy() || this.decodingCount > 0;
    this.callbacks.onSpeakingChange(busy);
  }

  /** 句子转投 audio 降级队列（逐帧一条，顺序播放即还原多帧整句） */
  private enqueueAudio(buf: SentenceBuffer, generation: number): void {
    // info 入队前世代复核（与解码完成复核同源的竞态窗口）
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
    this.playRefs.set(source, { buffer, startAt, endAt: startAt + buffer.duration });
    this.callbacks.onProgressSentence(sentenceId);
    this.refreshSpeaking();
    source.start(startAt);
  }

  /**
   * 取当前播放时刻的扬声器参考帧（16k f32 定长切片）；
   * 无播放/已播完/未初始化回 null（采音链直通不过 NLMS）
   */
  getRefFrame(): Float32Array | null {
    const ctx = this.ctx;
    if (!ctx || this.playRefs.size === 0) {
      return null;
    }
    const now = ctx.currentTime;
    // info 选此刻正在播放的句（startAt ≤ now < endAt）；多句链式时恰好一条命中，提前调度未起播的跳过
    let active: { buffer: AudioBuffer; startAt: number; endAt: number } | null = null;
    for (const entry of this.playRefs.values()) {
      if (now >= entry.startAt && now < entry.endAt) {
        active = entry;
        break;
      }
    }
    if (!active) {
      return null;
    }
    // info 播放进度换算样本偏移；偏移非法（sampleRate 缺失等异常环境）回 null 直通
    const offset = Math.round((now - active.startAt) * ctx.sampleRate);
    const durationSamples = Math.round((active.endAt - active.startAt) * ctx.sampleRate);
    if (!Number.isFinite(offset) || offset < 0 || offset >= durationSamples) {
      return null;
    }
    const channel = active.buffer.getChannelData(0);
    const available = Math.min(REF_FRAME_SAMPLES, channel.length - offset);
    if (available <= 0) {
      return null;
    }
    const out = new Float32Array(REF_FRAME_SAMPLES);
    out.set(channel.subarray(offset, offset + available));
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
