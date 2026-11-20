/**
 * AudioWorklet 处理器源码字符串：任意源采样率 → 16k 线性插值重采样 + 64ms 聚帧。
 *
 * addModule 需要脚本字符串；独立文件避免采集器主文件超行数上限，
 * 重采样数学与 ScriptProcessor 回退共用同一套常量（块尾部注入）。
 */

/** 目标采样率常量（16k mono） */
export const RESAMPLER_TARGET_RATE = 16000;

/** 每帧样本数（16k × 64ms） */
export const RESAMPLER_FRAME_SAMPLES = 1024;

/** worklet 处理器类源码（占位符 __TARGET_RATE__/__FRAME_SAMPLES__ 由主文件注入常量） */
export const RESAMPLER_PROCESSOR_SOURCE = `
class DiscussionResamplerProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    // 目标率与帧长由宿主注入，源率取 AudioWorkletGlobalScope 的 sampleRate
    this.targetRate = __TARGET_RATE__;
    this.frameSamples = __FRAME_SAMPLES__;
    // 重采样比（源样本数/目标样本数），>1 为降采样
    this.ratio = sampleRate / this.targetRate;
    // 输出环形累积缓冲（容量按最大加速比预留，防止越界）
    this.buffer = new Float32Array(this.frameSamples * Math.ceil(this.ratio) + this.frameSamples * 2);
    this.filled = 0;
    // 跨帧插值游标：prev 为上一源样本，pos 为输出点在当前源样本区间的相对位置，≤1 时产出
    this.prev = 0;
    this.pos = 1;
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

  // 追加一个源样本：pos 落在 [prev, cur] 区间内即按线性插值产出目标样本，步进 ratio 个源样本
  appendSample(cur) {
    while (this.pos <= 1 && this.filled < this.buffer.length) {
      this.buffer[this.filled] = this.prev + (cur - this.prev) * this.pos;
      this.filled += 1;
      this.pos += this.ratio;
    }
    this.pos -= 1;
    this.prev = cur;
  }

  // 按 frameSamples 聚帧回传（源率=16k 时 ratio=1 即直通）
  emitFrames() {
    while (this.filled >= this.frameSamples) {
      const frame = this.buffer.subarray(0, this.frameSamples).slice();
      let sum = 0;
      for (let i = 0; i < frame.length; i += 1) {
        sum += frame[i] * frame[i];
      }
      const rms = Math.min(1, Math.sqrt(sum / frame.length));
      this.port.postMessage({ pcm: frame, rms });
      this.buffer.copyWithin(0, this.frameSamples, this.filled);
      this.filled -= this.frameSamples;
    }
  }
}
registerProcessor('discussion-resampler', DiscussionResamplerProcessor);
`;

/** 注入常量后的完整 worklet 源码（addModule 直接使用） */
export const DISCUSSION_RESAMPLER_WORKLET = RESAMPLER_PROCESSOR_SOURCE.replace('__TARGET_RATE__', String(RESAMPLER_TARGET_RATE)).replace(
  '__FRAME_SAMPLES__',
  String(RESAMPLER_FRAME_SAMPLES),
);
