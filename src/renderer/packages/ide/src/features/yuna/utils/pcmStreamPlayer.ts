/**
 * 本地 TTS 连续 PCM 播放器
 *
 * 口径：
 * - 24kHz 单声道 PCM 分片按到达顺序排入 AudioContext，片段间保持连续；
 * - 避让通过 GainNode 实时调整，不重建队列、不重播；
 * - 停止时立即断开全部在播分片。
 */

import type { PcmStreamFrame } from '../../../../../../../shared/ide/pcmStream';

/** 默认采样率 */
const DEFAULT_SAMPLE_RATE = 24_000;

/** 分片解码为 Float32（Int16 小端） */
export function decodePcmChunk(base64: string): Float32Array {
  const binary = atob(base64);
  const samples = new Float32Array(Math.floor(binary.length / 2));
  for (let index = 0; index < samples.length; index += 1) {
    const low = binary.charCodeAt(index * 2);
    const high = binary.charCodeAt(index * 2 + 1);
    const value = (high << 8) | low;
    samples[index] = value >= 0x8000 ? (value - 0x10000) / 0x8000 : value / 0x8000;
  }
  return samples;
}

/** 播放器依赖（测试可注入） */
export interface PcmStreamPlayerDeps {
  /** 创建音频上下文 */
  createContext?: () => AudioContext | null;
}

/** 连续 PCM 播放器 */
export class PcmStreamPlayer {
  /** 音频上下文 */
  #context: AudioContext | null = null;
  /** 增益节点 */
  #gainNode: GainNode | null = null;
  /** 已排定的下一片开始时间 */
  #nextTime = 0;
  /** 当前采样率 */
  #sampleRate = DEFAULT_SAMPLE_RATE;
  /** 在播分片 */
  #sources = new Set<AudioBufferSourceNode>();
  /** 当前增益 */
  #gain = 1;
  /** 注入的上下文构造 */
  #createContext: () => AudioContext | null;

  constructor(deps: PcmStreamPlayerDeps = {}) {
    this.#createContext = deps.createContext ?? resolveAudioContext;
  }

  /** 当前排定时间（测试/诊断） */
  get scheduledUntil(): number {
    return this.#nextTime;
  }

  /** 当前采样率 */
  get sampleRate(): number {
    return this.#sampleRate;
  }

  /** 处理一帧流数据 */
  handle(frame: PcmStreamFrame): void {
    if (frame.type === 'start') {
      this.#start(frame.sampleRate);
      return;
    }
    if (frame.type === 'chunk') {
      this.#push(frame.data);
      return;
    }
    if (frame.type === 'end') {
      return;
    }
    if (frame.type === 'stop') {
      this.stop();
      return;
    }
    this.setGain(frame.gain);
  }

  /** 立即停止并清空队列 */
  stop(): void {
    for (const source of this.#sources) {
      try {
        source.stop();
      } catch {
        // info 已结束的分片无需重复停止
      }
    }
    this.#sources.clear();
    this.#nextTime = 0;
  }

  /** 释放上下文 */
  close(): void {
    this.stop();
    const context = this.#context;
    this.#context = null;
    this.#gainNode = null;
    if (context && context.state !== 'closed') {
      void context.close().catch(() => undefined);
    }
  }

  /** 设置播放增益（0-1） */
  setGain(gain: number): void {
    this.#gain = Math.max(0, Math.min(1, Number.isFinite(gain) ? gain : 1));
    this.#applyGain();
  }

  /** 开始一段连续流（已排定的后续分片继续保持连续） */
  #start(sampleRate: number): void {
    this.#sampleRate = Number.isFinite(sampleRate) && sampleRate > 0 ? sampleRate : DEFAULT_SAMPLE_RATE;
    const context = this.#ensureContext();
    if (!context) {
      return;
    }
    // info 分片合成会多次开始同一段流：仍在排程内时保留时间线，避免切断上一片
    if (this.#nextTime <= context.currentTime) {
      this.#nextTime = context.currentTime + 0.02;
    }
    this.#applyGain();
    void context.resume().catch(() => undefined);
  }

  /** 排入一片 PCM */
  #push(base64: string): void {
    const context = this.#ensureContext();
    if (!context) {
      return;
    }
    const samples = decodePcmChunk(base64);
    if (samples.length === 0) {
      return;
    }
    const buffer = context.createBuffer(1, samples.length, this.#sampleRate);
    buffer.getChannelData(0).set(samples);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(this.#gainNode ?? context.destination);
    const startAt = Math.max(context.currentTime + 0.005, this.#nextTime);
    source.start(startAt);
    this.#nextTime = startAt + buffer.duration;
    this.#sources.add(source);
    source.onended = () => {
      this.#sources.delete(source);
    };
    void context.resume().catch(() => undefined);
  }

  /** 获取或创建上下文 */
  #ensureContext(): AudioContext | null {
    if (this.#context) {
      return this.#context;
    }
    const context = this.#createContext();
    if (!context) {
      return null;
    }
    this.#context = context;
    this.#gainNode = context.createGain();
    this.#gainNode.connect(context.destination);
    this.#applyGain();
    return context;
  }

  /** 应用当前增益 */
  #applyGain(): void {
    if (!this.#gainNode || !this.#context) {
      return;
    }
    this.#gainNode.gain.setTargetAtTime(this.#gain, this.#context.currentTime, 0.02);
  }
}

/** 解析浏览器 AudioContext 构造器 */
function resolveAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') {
    return null;
  }
  const candidate = window as Window & typeof globalThis & { webkitAudioContext?: typeof AudioContext };
  const Ctor = candidate.AudioContext ?? candidate.webkitAudioContext;
  return Ctor ? new Ctor() : null;
}

/** 创建播放器 */
export function createPcmStreamPlayer(deps?: PcmStreamPlayerDeps): PcmStreamPlayer {
  return new PcmStreamPlayer(deps);
}
