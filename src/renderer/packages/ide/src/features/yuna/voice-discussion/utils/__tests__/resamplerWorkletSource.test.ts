/**
 * 重采样测试：48k→16k 线性插值正确性（worklet 源码 + 主线程回退共用算法）。
 *
 * worklet 侧通过受控执行环境实例化真实源码（stub AudioWorkletGlobalScope 全局），
 * 断言输出长度 = 输入/3 且正弦波频率不变（能量谱保持）。
 */

import { DISCUSSION_RESAMPLER_WORKLET } from '../../../../../../../agent-chat/src/voice-discussion/utils/resamplerWorkletSource';
import { createResamplerState, resampleLinear } from '../../../../../../../agent-chat/src/voice-discussion/utils/linearResampler';

/** 源采样率（48k） */
const SOURCE_RATE = 48000;

/** 目标采样率（16k） */
const TARGET_RATE = 16000;

/** 重采样比（48k/16k = 3） */
const RATIO = SOURCE_RATE / TARGET_RATE;

/** worklet 全局桩（AudioWorkletGlobalScope 的 sampleRate 与 postMessage 通道） */
interface WorkletHarness {
  /** 处理器实例 */
  processor: {
    process: (inputs: Float32Array[][]) => boolean;
  };
  /** worklet postMessage 发出的帧列表 */
  posted: { pcm: Float32Array; rms: number }[];
}

/** 在受控全局下执行 worklet 源码并实例化处理器（测真实发布代码的重采样数学） */
function instantiateWorklet(): WorkletHarness {
  const posted: { pcm: Float32Array; rms: number }[] = [];
  const registered: Record<string, unknown> = {};
  class AudioWorkletProcessor {
    /** worklet 消息端口桩：postMessage 收集帧输出 */
    readonly port = {
      postMessage: (data: { pcm: Float32Array; rms: number }): void => {
        posted.push(data);
      },
    };
  }
  const register = (name: string, ctor: unknown): void => {
    registered[name] = ctor;
  };
  const factory = new Function(
    'sampleRate',
    'AudioWorkletProcessor',
    'registerProcessor',
    DISCUSSION_RESAMPLER_WORKLET,
  );
  factory(SOURCE_RATE, AudioWorkletProcessor, register);
  const Ctor = registered['discussion-resampler'] as new () => WorkletHarness['processor'];
  return { processor: new Ctor(), posted };
}

/** 生成指定频率正弦波源样本 */
function makeSine(freq: number, sampleCount: number, sampleRate: number): Float32Array {
  const out = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i += 1) {
    out[i] = Math.sin((2 * Math.PI * freq * i) / sampleRate);
  }
  return out;
}

/** 简易过零频率估计（相邻同向过零点间距取均值） */
function estimateZeroCrossFreq(samples: Float32Array, sampleRate: number): number {
  const crossings: number[] = [];
  for (let i = 1; i < samples.length; i += 1) {
    if (samples[i - 1] <= 0 && samples[i] > 0) {
      crossings.push(i);
    }
  }
  if (crossings.length < 2) {
    return 0;
  }
  let totalGap = 0;
  for (let i = 1; i < crossings.length; i += 1) {
    totalGap += crossings[i] - crossings[i - 1];
  }
  return sampleRate / (totalGap / (crossings.length - 1));
}

describe('48k→16k 重采样（ratio=3）', () => {
  it('worklet 源码：输出长度 ≈ 输入/3 且帧长恒为 1024', () => {
    const { processor, posted } = instantiateWorklet();
    // info 喂 3 帧 48k×1024（=3072 源样本），应产出约 1024 目标样本 = 1 帧 16k×1024
    const sourceFrames = 3;
    for (let f = 0; f < sourceFrames; f += 1) {
      processor.process([[makeSine(220, 1024, SOURCE_RATE)]]);
    }
    const totalOut = posted.reduce((sum, frame) => sum + frame.pcm.length, 0);
    const expected = Math.floor((sourceFrames * 1024) / RATIO);
    // info 跨帧插值边界消耗，允许 ±2 目标样本偏差
    expect(Math.abs(totalOut - expected)).toBeLessThanOrEqual(2);
    for (const frame of posted) {
      expect(frame.pcm.length).toBe(1024);
      expect(frame.rms).toBeGreaterThan(0);
      expect(frame.rms).toBeLessThanOrEqual(1);
    }
  });

  it('worklet 源码：440Hz 正弦波重采样后频率不变', () => {
    const { processor, posted } = instantiateWorklet();
    const source = makeSine(440, 48000, SOURCE_RATE);
    // info 整段分块喂入（模拟 worklet render quantum）
    for (let i = 0; i < source.length; i += 512) {
      processor.process([[source.subarray(i, i + 512)]]);
    }
    const merged = new Float32Array(posted.reduce((sum, frame) => sum + frame.pcm.length, 0));
    let offset = 0;
    for (const frame of posted) {
      merged.set(frame.pcm, offset);
      offset += frame.pcm.length;
    }
    // info 去掉首尾边界各 64 样本后估频，容差 ±2Hz
    const measured = estimateZeroCrossFreq(merged.subarray(64, merged.length - 64), TARGET_RATE);
    expect(Math.abs(measured - 440)).toBeLessThan(2);
  });

  it('主线程回退算法：输出长度精确 = 输入/ratio 且正弦频率保持', () => {
    const state = createResamplerState();
    const source = makeSine(440, 48000, SOURCE_RATE);
    const out = resampleLinear(source, state, RATIO);
    // info 48000/3 = 16000 目标样本，步进整数比时无边界损耗
    expect(out.length).toBe(16000);
    const measured = estimateZeroCrossFreq(out.subarray(64, out.length - 64), TARGET_RATE);
    expect(Math.abs(measured - 440)).toBeLessThan(2);
  });

  it('主线程回退算法：ratio=1 直通拷贝且跨调用游标衔接', () => {
    const state = createResamplerState();
    const source = new Float32Array([0.1, 0.2, 0.3]);
    const out = resampleLinear(source, state, 1);
    expect(out).not.toBe(source);
    expect(out.length).toBe(3);
    // info Float32 精度：逐元素近似相等即可
    expect(out[0]).toBeCloseTo(0.1, 6);
    expect(out[1]).toBeCloseTo(0.2, 6);
    expect(out[2]).toBeCloseTo(0.3, 6);
    // info 跨调用保持游标：第二段继续产出且数量 ≈ 输入/ratio
    const out2 = resampleLinear(makeSine(440, 3000, SOURCE_RATE), state, RATIO);
    expect(Math.abs(out2.length - 1000)).toBeLessThanOrEqual(2);
  });
});
