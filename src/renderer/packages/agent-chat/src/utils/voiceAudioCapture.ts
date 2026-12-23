/**
 * 录音采集：麦克风流 → MediaRecorder（webm/opus）+ 逐帧 RMS 能量采样。
 *
 * 能量采样用于端点检测（静音自动结束）；录音失败时抛出具名错误，
 * 由调用方按 error.name 转换成可读提示。
 */

/** 采样帧间隔（毫秒） */
export const VOICE_FRAME_MS = 20;

/** 每批推送的帧数（约 100ms 一次端点检测 RPC） */
export const VOICE_BATCH_FRAMES = 5;

/** 录音分片节奏（毫秒）：供预览使用累计音频 */
export const VOICE_PREVIEW_TIMESLICE_MS = 700;

/** 录音采集配置 */
export interface VoiceCaptureOptions {
  /** 批量能量回调（0~1） */
  onEnergies: (energies: number[]) => void;
  /** 累计音频回调（用于本地预览转写） */
  onAudioChunk?: (blob: Blob) => void;
}

/** 录音采集控制器 */
export interface VoiceCapture {
  /** 申请麦克风并开始录音 */
  start: (options: VoiceCaptureOptions) => Promise<void>;
  /** 停止录音并返回音频 Blob */
  stop: () => Promise<Blob>;
  /** 取消录音并释放资源（不产出音频） */
  cancel: () => void;
  /** 录音期间的最大能量值（0~1） */
  getMaxEnergy: () => number;
  /** 录音已持续时长（毫秒） */
  getElapsedMs: () => number;
}

/** 首选录音 MIME 类型 */
const MIME_CANDIDATES = ['audio/webm;codecs=opus', 'audio/webm'];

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

/** 选择首个受支持的录音 MIME 类型 */
function pickMimeType(ctor: typeof MediaRecorder): string | undefined {
  const probe = (ctor as unknown as { isTypeSupported?: (type: string) => boolean }).isTypeSupported;
  if (typeof probe !== 'function') {
    return undefined;
  }
  return MIME_CANDIDATES.find((type) => probe(type));
}

/** 计算时域帧能量（RMS，钳制到 0~1） */
function frameEnergy(samples: Float32Array): number {
  let sum = 0;
  for (const sample of samples) {
    sum += sample * sample;
  }
  return Math.min(1, Math.sqrt(sum / Math.max(1, samples.length)));
}

/** 创建录音采集控制器 */
export function createVoiceCapture(): VoiceCapture {
  /** 麦克风流 */
  let stream: MediaStream | null = null;
  /** 录音器 */
  let recorder: MediaRecorder | null = null;
  /** 录音停止完成信号 */
  let stopped: Promise<void> | null = null;
  /** 音频分片 */
  let chunks: Blob[] = [];
  /** 实际录音 MIME 类型 */
  let mimeType = 'audio/webm';
  /** 音频上下文 */
  let context: AudioContext | null = null;
  /** 分析节点 */
  let analyser: AnalyserNode | null = null;
  /** 帧采样缓冲 */
  let samples: Float32Array<ArrayBuffer> | null = null;
  /** 采样定时器 */
  let timer: number | null = null;
  /** 待批量推送的能量帧 */
  let pending: number[] = [];
  /** 录音期间最大能量 */
  let maxEnergy = 0;
  /** 录音开始时间戳 */
  let startedAt = 0;
  /** 当前采集回调（停止采样时用于冲出剩余能量帧） */
  let optionsRef: VoiceCaptureOptions | null = null;

  /** 停止能量采样并释放音频节点 */
  const stopSampling = (): void => {
    if (timer !== null) {
      window.clearInterval(timer);
      timer = null;
    }
    // info 收尾前把不足一批的能量帧推出去，避免末尾静音判定缺帧
    if (pending.length > 0 && optionsRef !== null) {
      const rest = pending;
      pending = [];
      optionsRef.onEnergies(rest);
    }
    analyser?.disconnect();
    analyser = null;
    samples = null;
    const currentContext = context;
    context = null;
    if (currentContext && currentContext.state !== 'closed') {
      void currentContext.close().catch(() => undefined);
    }
  };

  /** 释放麦克风轨道与录音器 */
  const release = (): void => {
    if (stream) {
      for (const track of stream.getTracks()) {
        track.stop();
      }
      stream = null;
    }
    if (recorder) {
      recorder.ondataavailable = null;
      recorder.onstop = null;
      recorder = null;
    }
    stopped = null;
    chunks = [];
    pending = [];
    maxEnergy = 0;
    startedAt = 0;
    optionsRef = null;
  };

  /** 启动能量采样 */
  const startSampling = (mediaStream: MediaStream, options: VoiceCaptureOptions): void => {
    optionsRef = options;
    const Ctor = getAudioContextCtor();
    if (!Ctor) {
      return;
    }
    try {
      context = new Ctor();
      void context.resume().catch(() => undefined);
      const source = context.createMediaStreamSource(mediaStream);
      analyser = context.createAnalyser();
      analyser.fftSize = 512;
      source.connect(analyser);
      const buffer = new Float32Array(analyser.fftSize) as Float32Array<ArrayBuffer>;
      samples = buffer;
      timer = window.setInterval(() => {
        const node = analyser;
        const frame = samples;
        if (!node || !frame) {
          return;
        }
        node.getFloatTimeDomainData(frame);
        const energy = frameEnergy(frame);
        if (energy > maxEnergy) {
          maxEnergy = energy;
        }
        pending.push(energy);
        if (pending.length >= VOICE_BATCH_FRAMES) {
          const batch = pending;
          pending = [];
          options.onEnergies(batch);
        }
      }, VOICE_FRAME_MS);
    } catch {
      // info 能量采样失败不影响录音本身，仅失去静音自动结束能力
      stopSampling();
    }
  };

  /** 申请麦克风并开始录音 */
  const start = async (options: VoiceCaptureOptions): Promise<void> => {
    const mediaDevices = typeof navigator === 'undefined' ? undefined : navigator.mediaDevices;
    if (!mediaDevices?.getUserMedia) {
      throw createNamedError('NotSupportedError', 'media-devices-unavailable');
    }
    const mediaStream = await mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
    });
    const RecorderCtor = typeof window === 'undefined' ? undefined : window.MediaRecorder;
    if (typeof RecorderCtor !== 'function') {
      for (const track of mediaStream.getTracks()) {
        track.stop();
      }
      throw createNamedError('NotSupportedError', 'media-recorder-unavailable');
    }
    stream = mediaStream;
    const picked = pickMimeType(RecorderCtor);
    mimeType = picked ?? 'audio/webm';
    const instance = picked ? new RecorderCtor(mediaStream, { mimeType: picked }) : new RecorderCtor(mediaStream);
    recorder = instance;
    chunks = [];
    instance.ondataavailable = (event: BlobEvent) => {
      if (event.data && event.data.size > 0) {
        chunks.push(event.data);
      }
      // info 预览读取的是累计音频，避免 WebM 分片缺少头部无法独立解码
      if (chunks.length > 0) {
        optionsRef?.onAudioChunk?.(new Blob(chunks, { type: mimeType }));
      }
    };
    stopped = new Promise<void>((resolve) => {
      instance.onstop = () => resolve();
    });
    instance.start(VOICE_PREVIEW_TIMESLICE_MS);
    startedAt = Date.now();
    maxEnergy = 0;
    pending = [];
    startSampling(mediaStream, options);
  };

  /** 停止录音并返回音频 Blob */
  const stop = async (): Promise<Blob> => {
    const current = recorder;
    stopSampling();
    if (current && current.state !== 'inactive') {
      current.stop();
      if (stopped) {
        await stopped;
      }
    }
    const blob = new Blob(chunks, { type: mimeType });
    release();
    return blob;
  };

  /** 取消录音并释放资源 */
  const cancel = (): void => {
    const current = recorder;
    stopSampling();
    if (current && current.state !== 'inactive') {
      try {
        current.stop();
      } catch {
        // info 已停止时忽略，继续释放轨道
      }
    }
    release();
  };

  /** 读取录音期间最大能量 */
  const getMaxEnergy = (): number => maxEnergy;

  /** 读取录音已持续时长（毫秒） */
  const getElapsedMs = (): number => (startedAt > 0 ? Date.now() - startedAt : 0);

  return { start, stop, cancel, getMaxEnergy, getElapsedMs };
}
