/**
 * 麦克风采音控制器：getUserMedia → 16k AudioContext → AudioWorklet 聚帧回传。
 *
 * worklet 不可用时回退 ScriptProcessor；每 64ms 一帧
 * postMessage({ pcm: Float32Array, rms: number })；stop 释放全部资源。
 */

/** 目标采样率常量（16k mono） */
export const DISCUSSION_SAMPLE_RATE = 16000;

/** 聚帧时长（毫秒）——16k 下 1024 样本 */
export const DISCUSSION_FRAME_MS = 64;

/** 每帧样本数（16k × 64ms） */
export const DISCUSSION_FRAME_SAMPLES = 1024;

/** AudioWorklet 处理器源码（字符串，addModule 用）：源率≠16k 时线性插值重采样，每 64ms 一帧回传 PCM+RMS */
export const DISCUSSION_RESAMPLER_WORKLET = `
class DiscussionResamplerProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    // info 目标帧容量（按 16k×64ms 预算，源率更高时按比例放大缓冲）
    const ratio = sampleRate / 16000;
    this.capacity = Math.ceil(1024 * ratio) + 1024;
    this.buffer = new Float32Array(this.capacity);
    this.filled = 0;
    // info 线性插值游标：pos 为源缓冲中的浮点位置，prev/last 为跨帧插值边界样本
    this.pos = 0;
    this.prev = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || input.length === 0) {
      return true;
    }
    const channel = input[0];
    if (!channel) {
      return true;
    }
    for (let i = 0; i < channel.length; i += 1) {
      this.appendSample(channel[i]);
    }
    this.emitFrames();
    return true;
  }

  // info 追加一个源样本，必要时按 16k 步进线性插值产出重采样样本
  appendSample(sample) {
    while (this.pos >= 1 && this.filled < this.capacity) {
      this.pos -= 1;
      const value = this.prev + (sample - this.prev) * (1 - this.pos);
      this.buffer[this.filled] = value;
      this.filled += 1;
    }
    this.prev = sample;
    this.pos += 1;
  }

  // info 按 1024 样本聚帧回传（源率=16k 时即为直通）
  emitFrames() {
    while (this.filled >= 1024) {
      const frame = this.buffer.subarray(0, 1024).slice();
      let sum = 0;
      for (let i = 0; i < frame.length; i += 1) {
        sum += frame[i] * frame[i];
      }
      const rms = Math.min(1, Math.sqrt(sum / frame.length));
      this.port.postMessage({ pcm: frame, rms });
      this.buffer.copyWithin(0, 1024, this.filled);
      this.filled -= 1024;
    }
  }
}
registerProcessor('discussion-resampler', DiscussionResamplerProcessor);
`;

/** 采集帧回调参数 */
export interface DiscussionCaptureFrame {
  /** 回调：16k mono PCM 帧 + 该帧 RMS 能量 */
  onFrame: (pcm: Float32Array, rms: number) => void;
}

/** 采集控制器 */
export interface DiscussionCapture {
  /** 申请麦克风并开始采集（16k 单声道 AudioContext） */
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

  /** ScriptProcessor 回退：聚帧到 1024 样本再回调 */
  const startScriptProcessor = (ctx: AudioContext): void => {
    const ctxWithScript = ctx as AudioContext & {
      createScriptProcessor: (bufferSize: number, inCh: number, outCh: number) => ScriptProcessorNode;
    };
    const node = ctxWithScript.createScriptProcessor(1024, 1, 1);
    scriptNode = node;
    scriptBuffer = new Float32Array(0);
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
      const input = event.inputBuffer.getChannelData(0);
      let merged = scriptBuffer;
      for (let i = 0; i < input.length; i += 1) {
        merged = appendSample(merged, input[i]);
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
      // info 指定采样率失败回退默认采样率（worklet 内线性重采样兜底）
      ctx = new Ctor();
    }
    context = ctx;
    source = ctx.createMediaStreamSource(mediaStream);
    // info 优先 AudioWorklet；addModule 失败（老浏览器）回退 ScriptProcessor
    try {
      const workletUrl = URL.createObjectURL(new Blob([DISCUSSION_RESAMPLER_WORKLET], { type: 'application/javascript' }));
      await ctx.audioWorklet.addModule(workletUrl);
      URL.revokeObjectURL(workletUrl);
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
