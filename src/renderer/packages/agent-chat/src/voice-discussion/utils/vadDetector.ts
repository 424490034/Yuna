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
  /** 冲出打断模式期间挂起的完整段（收到 interrupted 事件时调用；普通离模丢弃） */
  flushInterruptPending: () => void;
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
  /** 开段时预置环快照（段首回填用，开段时点固定避免环滚动污染段尾） */
  let preRollSnapshot: Float32Array = new Float32Array(0);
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
  /** 打断模式期间挂起的完整段（等打断裁决；interrupted → 冲出产段，普通离模 → 丢弃） */
  let interruptPending: Float32Array[] = [];

  /** 计算时域帧能量（RMS，钳制到 0~1） */
  const computeRms = (frame: Float32Array): number => {
    let sum = 0;
    for (const sample of frame) {
      sum += sample * sample;
    }
    return Math.min(1, Math.sqrt(sum / Math.max(1, frame.length)));
  };

  /** 清空当前段状态（含预置环快照引用） */
  const clearSegment = (): void => {
    speaking = false;
    preRollSnapshot = new Float32Array(0);
    segment = new Float32Array(0);
    speechMs = 0;
    segmentMs = 0;
    silenceMsAcc = 0;
  };

  /** 预置环读出（按时间顺序拼接最近 preRollMs 音频）：未满读 [0..pos)，满后从写指针读 [pos..end) ++ [0..pos) */
  const drainPreRoll = (): Float32Array => {
    const out = new Float32Array(preRollSamples);
    if (!preRollFull) {
      out.set(preRoll.subarray(0, preRollPos), 0);
      return out.subarray(0, preRollPos).slice();
    }
    out.set(preRoll.subarray(preRollPos), 0);
    out.set(preRoll.subarray(0, preRollPos), preRollSamples - preRollPos);
    return out;
  };

  /** 预置环按样本推进写入（跨帧保持时间序，环满置位并回绕写指针） */
  const writePreRoll = (frame: Float32Array): void => {
    for (let i = 0; i < frame.length; i += 1) {
      preRoll[preRollPos] = frame[i];
      preRollPos += 1;
      if (preRollPos >= preRollSamples) {
        preRollPos = 0;
        preRollFull = true;
      }
    }
  };

  /** 结束当前段：语音达标才回调产段（打断模式下挂起 pending，由 flushInterruptPending 或离模裁决） */
  const finalizeSegment = (): void => {
    if (!speaking) {
      return;
    }
    if (speechMs >= minSpeechMs && segment.length > 0) {
      const merged = new Float32Array(preRollSnapshot.length + segment.length);
      merged.set(preRollSnapshot, 0);
      merged.set(segment, preRollSnapshot.length);
      // info 打断模式产段挂起：等打断裁决（interrupted → flushInterruptPending 产出；回合自然结束 → 离模丢弃）
      if (interruptMode) {
        interruptPending.push(merged);
      } else {
        options.onSegment(merged);
      }
    }
    clearSegment();
  };

  /** 喂入一帧 16k PCM 样本 */
  const feed = (frame: Float32Array): void => {
    const rms = computeRms(frame);
    options.onLevel?.(rms);
    // info 打断模式仍维持开段/断句状态机（为打断语续采缓冲），只是产段挂起 pending（等打断裁决统一冲出或丢弃）
    // info 预置环无论是否在段中持续滚动，覆盖最旧样本
    const frameMs = (frame.length * 1000) / options.sampleRate;
    if (rms >= openLevel) {
      // info 超阈帧：开段或续段，静音计时清零；开段时先快照环内开口前音频，开口帧只经段缓冲入段一次
      if (!speaking) {
        preRollSnapshot = drainPreRoll();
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
        // info 断句后 speaking 已复位，后续上限检查自然跳过，继续走末尾写环保持恒滚动
        finalizeSegment();
      }
    }
    // info 单段上限：总时长（hot+静音）达到上限即强制滚段；本帧已入段缓冲，断句后不再重复追加
    const totalMs = speaking ? segmentMs + speechMs : 0;
    if (speaking && totalMs >= maxSegmentMs) {
      finalizeSegment();
      if (rms >= openLevel) {
        speaking = true;
        speechMs = 0;
        segmentMs = 0;
        silenceMsAcc = 0;
      }
    }
    // info 写环统一放在段逻辑之后：快照取开口前音频，开口帧只进段缓冲一次，环滚动语义不变
    writePreRoll(frame);
  };

  /** 打断模式切换：true=清当前段与预置环（旧回合残段不续采），此后产段挂起 pending；false=丢弃挂起段（回合自然结束防误触发） */
  const setInterruptMode = (on: boolean): void => {
    interruptMode = on;
    if (on) {
      clearSegment();
      preRoll.fill(0);
      preRollPos = 0;
      preRollFull = false;
      return;
    }
    // info 普通离模（回合自然完成，无打断）：挂起段丢弃；仍在段中的残段恢复正常产段语义
    interruptPending = [];
    finalizeSegment();
  };

  /** 冲出打断模式期间挂起段与在段残段（收到 interrupted 事件时调用；打断语立即转写进入主持人调度） */
  const flushInterruptPending = (): void => {
    // info 在段中：先把残段按断句收尾（达标句挂起 pending，不足丢弃），再统一冲出
    finalizeSegment();
    const pending = interruptPending;
    interruptPending = [];
    for (const pcm of pending) {
      options.onSegment(pcm);
    }
  };

  /** 重置（丢弃缓冲与预置环） */
  const reset = (): void => {
    clearSegment();
    interruptPending = [];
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

  return { feed, setInterruptMode, flushInterruptPending, reset, flush, isSpeaking };
}

/** 段缓冲追加一帧（扩容拼接） */
function concatSegment(current: Float32Array, frame: Float32Array): Float32Array {
  const merged = new Float32Array(current.length + frame.length);
  merged.set(current, 0);
  merged.set(frame, current.length);
  return merged;
}
