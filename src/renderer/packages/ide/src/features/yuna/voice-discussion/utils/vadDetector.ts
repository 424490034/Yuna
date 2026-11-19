/**
 * 客户端 RMS VAD 分句器：16k PCM 逐帧喂入，能量开段、静音断句、短语音弃段、单段上限滚段。
 *
 * 断句回调整段 16k mono Float32Array PCM（含预置环回填），
 * 打断模式下不产段仅回调逐帧能量（供打断裁决上行）。
 */

/** VAD 配置（默认值即设计参数） */
export interface VadDetectorOptions {
  /** 开段能量阈值 */
  openLevel?: number;
  /** 静音断句时长（毫秒） */
  silenceMs?: number;
  /** 最短有效语音（毫秒） */
  minSpeechMs?: number;
  /** 单段上限（毫秒） */
  maxSegmentMs?: number;
  /** 预置环时长（毫秒，回填开口前音频防切字首） */
  preRollMs?: number;
  /** 采样率（用于时长换算） */
  sampleRate: number;
  /** 断句回调（整段 16k mono Float32 PCM） */
  onSegment: (pcm: Float32Array) => void;
  /** 逐帧能量回调（interruptMode 时渲染层用于 vad 上行） */
  onLevel?: (rms: number) => void;
}

/** VAD 检测器控制器 */
export interface VadDetector {
  /** 喂入一帧 16k PCM 样本 */
  feed: (frame: Float32Array) => void;
  /** 打断模式切换：true=不产段只回调 onLevel（供打断裁决上行） */
  setInterruptMode: (on: boolean) => void;
  /** 重置（丢弃缓冲与预置环） */
  reset: () => void;
  /** 冲出当前缓冲（强制断句，会话结束时用；不足 minSpeechMs 丢弃） */
  flush: () => void;
  /** 是否在段中 */
  isSpeaking: () => boolean;
}

/** 开段能量阈值默认值 */
const DEFAULT_OPEN_LEVEL = 0.015;
/** 静音断句时长默认值（毫秒） */
const DEFAULT_SILENCE_MS = 1500;
/** 最短有效语音默认值（毫秒） */
const DEFAULT_MIN_SPEECH_MS = 250;
/** 单段上限默认值（毫秒） */
const DEFAULT_MAX_SEGMENT_MS = 30000;
/** 预置环时长默认值（毫秒） */
const DEFAULT_PRE_ROLL_MS = 250;

/** 创建 VAD 检测器 */
export function createVadDetector(options: VadDetectorOptions): VadDetector {
  /** 开段能量阈值 */
  const openLevel = options.openLevel ?? DEFAULT_OPEN_LEVEL;
  /** 静音断句时长（毫秒） */
  const silenceMs = options.silenceMs ?? DEFAULT_SILENCE_MS;
  /** 最短有效语音（毫秒） */
  const minSpeechMs = options.minSpeechMs ?? DEFAULT_MIN_SPEECH_MS;
  /** 单段上限（毫秒） */
  const maxSegmentMs = options.maxSegmentMs ?? DEFAULT_MAX_SEGMENT_MS;
  /** 预置环容量（样本数） */
  const preRollSamples = Math.round(((options.preRollMs ?? DEFAULT_PRE_ROLL_MS) * options.sampleRate) / 1000);
  /** 预置环缓冲 */
  const preRoll = new Float32Array(preRollSamples);
  /** 预置环写入位置 */
  let preRollPos = 0;
  /** 预置环是否已满（决定读出顺序） */
  let preRollFull = false;
  /** 是否在段中 */
  let speaking = false;
  /** 当前段缓冲 */
  let segment: Float32Array = new Float32Array(0);
  /** 当前段累计语音时长（毫秒，只累计超阈帧） */
  let speechMs = 0;
  /** 当前段累计总时长（毫秒，含段内静音） */
  let segmentMs = 0;
  /** 段内静音累计时长（毫秒） */
  let silenceMsAcc = 0;
  /** 打断模式标记 */
  let interruptMode = false;

  /** 计算时域帧能量（RMS，钳制到 0~1） */
  const computeRms = (frame: Float32Array): number => {
    let sum = 0;
    for (const sample of frame) {
      sum += sample * sample;
    }
    return Math.min(1, Math.sqrt(sum / Math.max(1, frame.length)));
  };

  /** 清空当前段状态 */
  const clearSegment = (): void => {
    speaking = false;
    segment = new Float32Array(0);
    speechMs = 0;
    segmentMs = 0;
    silenceMsAcc = 0;
  };

  /** 预置环读出（按时间顺序拼接最近 preRollMs 音频） */
  const drainPreRoll = (): Float32Array => {
    const length = preRollFull ? preRollSamples : preRollPos;
    const out = new Float32Array(length);
    out.set(preRoll.subarray(0, length));
    return out;
  };

  /** 结束当前段：语音达标才回调整段 PCM（含预置环回填） */
  const finalizeSegment = (): void => {
    if (!speaking) {
      return;
    }
    if (speechMs >= minSpeechMs && segment.length > 0) {
      const pre = drainPreRoll();
      const merged = new Float32Array(pre.length + segment.length);
      merged.set(pre, 0);
      merged.set(segment, pre.length);
      options.onSegment(merged);
    }
    clearSegment();
  };

  /** 喂入一帧 16k PCM 样本 */
  const feed = (frame: Float32Array): void => {
    const rms = computeRms(frame);
    options.onLevel?.(rms);
    if (interruptMode) {
      return;
    }
    // info 预置环无论是否在段中持续滚动，覆盖最旧样本
    const space = Math.min(frame.length, preRollSamples);
    const tailRoom = preRollSamples - preRollPos;
    if (frame.length <= tailRoom) {
      preRoll.set(frame.subarray(0, frame.length), preRollPos);
      preRollPos += frame.length;
    } else {
      preRoll.set(frame.subarray(0, tailRoom), preRollPos);
      preRoll.set(frame.subarray(tailRoom, space), 0);
      preRollPos = frame.length - tailRoom;
    }
    if (preRollPos >= preRollSamples) {
      preRollFull = true;
      preRollPos = 0;
    }
    const frameMs = (frame.length * 1000) / options.sampleRate;
    if (rms >= openLevel) {
      // info 超阈帧：开段或续段，静音计时清零
      if (!speaking) {
        speaking = true;
        segment = new Float32Array(0);
        speechMs = 0;
        segmentMs = 0;
        silenceMsAcc = 0;
      }
      segment = concatSegment(segment, frame);
      speechMs += frameMs;
      silenceMsAcc = 0;
    } else if (speaking) {
      // info 段内静音：缓冲继续累计并判定静音断句与单段上限
      segment = concatSegment(segment, frame);
      segmentMs += frameMs;
      silenceMsAcc += frameMs;
      if (silenceMsAcc >= silenceMs) {
        finalizeSegment();
        return;
      }
    }
    // info 单段上限：总时长（hot+静音）达到上限即强制滚段，当前帧仍 hot 则立即开新段
    const totalMs = speaking ? segmentMs + speechMs : 0;
    if (speaking && totalMs >= maxSegmentMs) {
      finalizeSegment();
      if (rms >= openLevel) {
        speaking = true;
        segment = new Float32Array(0);
        speechMs = 0;
        segmentMs = 0;
        silenceMsAcc = 0;
        segment = concatSegment(segment, frame);
        speechMs += frameMs;
        silenceMsAcc = 0;
      }
    }
  };

  /** 打断模式切换：true=清当前段与预置环，后续只回调 onLevel 不产段 */
  const setInterruptMode = (on: boolean): void => {
    interruptMode = on;
    if (on) {
      clearSegment();
      preRoll.fill(0);
      preRollPos = 0;
      preRollFull = false;
    }
  };

  /** 重置（丢弃缓冲与预置环） */
  const reset = (): void => {
    clearSegment();
    preRoll.fill(0);
    preRollPos = 0;
    preRollFull = false;
  };

  /** 冲出当前缓冲（强制断句；不足最短语音丢弃） */
  const flush = (): void => {
    finalizeSegment();
  };

  /** 是否在段中 */
  const isSpeaking = (): boolean => speaking;

  return { feed, setInterruptMode, reset, flush, isSpeaking };
}

/** 段缓冲追加一帧（扩容拼接） */
function concatSegment(current: Float32Array, frame: Float32Array): Float32Array {
  const merged = new Float32Array(current.length + frame.length);
  merged.set(current, 0);
  merged.set(frame, current.length);
  return merged;
}
