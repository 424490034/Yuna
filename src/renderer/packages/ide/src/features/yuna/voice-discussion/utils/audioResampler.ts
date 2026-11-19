/**
 * 麦克风采音控制器：getUserMedia → AudioContext → AudioWorklet 重采样聚帧回传。
 *
 * 优先以 16k 采样率建 context（多数平台直采直通）；context 采样率不可指定或
 * worklet 不可用时回退 ScriptProcessor（主线程线性重采样到 16k）。
 * 每 64ms 一帧 postMessage({ pcm: Float32Array, rms: number })；stop 释放全部资源。
 */

import {
  DISCUSSION_RESAMPLER_WORKLET,
  RESAMPLER_FRAME_SAMPLES,
  RESAMPLER_TARGET_RATE,
} from './resamplerWorkletSource';
import { createResamplerState, resampleLinear } from './linearResampler';

/** 目标采样率常量（16k mono） */
export const DISCUSSION_SAMPLE_RATE = RESAMPLER_TARGET_RATE;

/** 聚帧时长（毫秒）——16k 下 1024 样本 */
export const DISCUSSION_FRAME_MS = (RESAMPLER_FRAME_SAMPLES * 1000) / RESAMPLER_TARGET_RATE;

/** 每帧样本数（16k × 64ms） */
export const DISCUSSION_FRAME_SAMPLES = RESAMPLER_FRAME_SAMPLES;

/** 采集帧回调参数 */
export interface DiscussionCaptureFrame {
  /** 回调：16k mono PCM 帧 + 该帧 RMS 能量 */
  onFrame: (pcm: Float32Array, rms: number) => void;
}

/** 采集控制器 */
export interface DiscussionCapture {
  /** 申请麦克风并开始采集（16k 单声道输出） */
  start: (options: DiscussionCaptureFrame) => Promise<void>;
  /** 停止并释放全部资源 */
  stop: () => Promise<void>;
  /** 采样率常量 16000 */
  readonly sampleRate: 16000;
}

/** 创建具名错误（调用方按 name 映射提示） */
function createNamedError(name: string, message: string): Error {
  const error = new Error(message);
  error.name = name;
  return error;
}

/** 取浏览器 AudioContext 构造器（兼容旧 webkit 前缀） */
function getAudioContextCtor(): typeof AudioContext | null {
  if (typeof window === 'undefined') {
    return null;
  }
  const candidate = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return candidate.AudioContext ?? candidate.webkitAudioContext ?? null;
}

/** 计算时域帧能量（RMS，钳制到 0~1） */
function computeRms(samples: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < samples.length; i += 1) {
    sum += samples[i] * samples[i];
  }
  return Math.min(1, Math.sqrt(sum / Math.max(1, samples.length)));
}

/** 创建采集控制器 */
export function createDiscussionCapture(): DiscussionCapture {
  /** 麦克风流 */
  let stream: MediaStream | null = null;
  /** 音频上下文 */
  let context: AudioContext | null = null;
  /** 源节点 */
  let source: MediaStreamAudioSourceNode | null = null;
  /** worklet 节点 */
  let workletNode: AudioWorkletNode | null = null;
  /** 回退脚本处理器节点 */
  let scriptNode: ScriptProcessorNode | null = null;
  /** ScriptProcessor 聚帧缓冲 */
  let scriptBuffer: Float32Array = new Float32Array(0);
  /** ScriptProcessor 重采样状态（跨帧保持插值游标） */
  let scriptResampler = createResamplerState();
  /** ScriptProcessor 实际源采样率（context 建好时确定） */
  let scriptSourceRate = RESAMPLER_TARGET_RATE;
  /** 当前帧回调 */
  let onFrameRef: ((pcm: Float32Array, rms: number) => void) | null = null;

  /** 释放音频图与上下文 */
  const teardownGraph = async (): Promise<void> => {
    if (workletNode) {
      workletNode.port.onmessage = null;
      workletNode.disconnect();
      workletNode = null;
    }
    if (scriptNode) {
      scriptNode.onaudioprocess = null;
      scriptNode.disconnect();
      scriptNode = null;
    }
    if (source) {
      source.disconnect();
      source = null;
    }
    scriptBuffer = new Float32Array(0);
    scriptResampler = createResamplerState();
    onFrameRef = null;
    const current = context;
    context = null;
    if (current && current.state !== 'closed') {
      await current.close().catch(() => undefined);
    }
  };

  /** 停止并释放全部资源 */
  const stop = async (): Promise<void> => {
    await teardownGraph();
    if (stream) {
      for (const track of stream.getTracks()) {
        track.stop();
      }
      stream = null;
    }
  };

  /** ScriptProcessor 回退：源率≠16k 先线性重采样，再聚帧到 1024 样本回调 */
  const startScriptProcessor = (ctx: AudioContext): void => {
    const ctxWithScript = ctx as AudioContext & {
      createScriptProcessor: (bufferSize: number, inCh: number, outCh: number) => ScriptProcessorNode;
    };
    const node = ctxWithScript.createScriptProcessor(1024, 1, 1);
    scriptNode = node;
    scriptBuffer = new Float32Array(0);
    scriptResampler = createResamplerState();
    scriptSourceRate = ctx.sampleRate;
    const src = source;
    if (!src) {
      node.disconnect();
      return;
    }
    src.connect(node);
    // info 目的节点必须连接才能驱动 onaudioprocess（连静音增益避免声卡回放）
    const sink = ctx.createGain();
    sink.gain.value = 0;
    node.connect(sink);
    sink.connect(ctx.destination);
    node.onaudioprocess = (event: AudioProcessingEvent) => {
      const cb = onFrameRef;
      if (!cb) {
        return;
      }
      // info 源率≠目标率时先重采样到 16k（与 worklet 内算法同构）
      const ratio = scriptSourceRate / RESAMPLER_TARGET_RATE;
      const sourceData = event.inputBuffer.getChannelData(0);
      const resampled = ratio === 1 ? sourceData : resampleLinear(sourceData, scriptResampler, ratio);
      let merged = scriptBuffer;
      for (let i = 0; i < resampled.length; i += 1) {
        merged = appendSample(merged, resampled[i]);
        if (merged.length >= DISCUSSION_FRAME_SAMPLES) {
          const frame = merged.slice(0, DISCUSSION_FRAME_SAMPLES);
          cb(frame, computeRms(frame));
          merged = merged.slice(DISCUSSION_FRAME_SAMPLES);
        }
      }
      scriptBuffer = merged;
    };
  };

  /** 申请麦克风并开始采集 */
  const start = async (options: DiscussionCaptureFrame): Promise<void> => {
    const mediaDevices = typeof navigator === 'undefined' ? undefined : navigator.mediaDevices;
    if (!mediaDevices?.getUserMedia) {
      throw createNamedError('NotSupportedError', 'media-devices-unavailable');
    }
    onFrameRef = options.onFrame;
    const mediaStream = await mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    stream = mediaStream;
    const Ctor = getAudioContextCtor();
    if (!Ctor) {
      await stop();
      throw createNamedError('NotSupportedError', 'audio-context-unavailable');
    }
    let ctx: AudioContext;
    try {
      ctx = new Ctor({ sampleRate: DISCUSSION_SAMPLE_RATE });
    } catch {
      // info 指定采样率失败回退默认采样率（采集链路内重采样到 16k）
      ctx = new Ctor();
    }
    context = ctx;
    source = ctx.createMediaStreamSource(mediaStream);
    // info 优先 AudioWorklet；addModule 失败（老浏览器）回退 ScriptProcessor
    let workletUrl: string | null = null;
    try {
      workletUrl = URL.createObjectURL(new Blob([DISCUSSION_RESAMPLER_WORKLET], { type: 'application/javascript' }));
      await ctx.audioWorklet.addModule(workletUrl);
      const node = new AudioWorkletNode(ctx, 'discussion-resampler');
      workletNode = node;
      node.port.onmessage = (event: MessageEvent) => {
        const data = event.data as { pcm?: Float32Array; rms?: number };
        const cb = onFrameRef;
        if (!cb || !data || !(data.pcm instanceof Float32Array)) {
          return;
        }
        cb(data.pcm, typeof data.rms === 'number' ? data.rms : computeRms(data.pcm));
      };
      source.connect(node);
      // info 不连 destination：纯采集避免回放
    } catch {
      await teardownGraph();
      const CtorRetry = getAudioContextCtor();
      if (!CtorRetry) {
        await stop();
        throw createNamedError('NotSupportedError', 'audio-worklet-unavailable');
      }
      let retryCtx: AudioContext;
      try {
        retryCtx = new CtorRetry({ sampleRate: DISCUSSION_SAMPLE_RATE });
      } catch {
        retryCtx = new CtorRetry();
      }
      context = retryCtx;
      source = retryCtx.createMediaStreamSource(mediaStream);
      startScriptProcessor(retryCtx);
    } finally {
      // info blob URL 无论成功失败都要回收，避免内存泄漏
      if (workletUrl) {
        URL.revokeObjectURL(workletUrl);
      }
    }
  };

  return { start, stop, sampleRate: DISCUSSION_SAMPLE_RATE as 16000 };
}

/** 缓冲追加一个样本（扩容拼接） */
function appendSample(current: Float32Array, sample: number): Float32Array {
  const merged = new Float32Array(current.length + 1);
  merged.set(current, 0);
  merged[current.length] = sample;
  return merged;
}
