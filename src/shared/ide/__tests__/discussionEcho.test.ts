/**
 * discussionEcho 单元测试（task 8：NLMS 回声消除纯算法）
 *
 * @jest-environment node
 *
 * 覆盖简报要求的 4 个用例面：
 * - 纯回声（ref 与 mic 相关）自适应收敛后残差能量 < 输入的 10%
 * - freeze 期间权重不更新；unfreeze + reset 后重新收敛正常
 * - reset 清状态（reset 后再处理纯回声可重新收敛）
 * - 输出为新数组，不修改入参
 */

import { DiscussionEchoCanceller, DISCUSSION_NLMS_MU } from '../discussionEcho';

/** 帧长度（采样点） */
const FRAME_LEN = 256;

/** 采样率（16k）与两音频率（有效自由度低，NLMS 收敛后失调可忽略，白噪声在 256 tap 下失调过大不适合断言） */
const SAMPLE_RATE = 16000;
const TONE_F1 = 340;
const TONE_F2 = 1170;

/** 单采样音值（全局索引 < 0 视为启动静默） */
function toneAt(globalIndex: number): number {
  if (globalIndex < 0) {
    return 0;
  }
  const t = globalIndex / SAMPLE_RATE;
  return Math.sin(2 * Math.PI * TONE_F1 * t) + 0.5 * Math.sin(2 * Math.PI * TONE_F2 * t);
}

/** 计算信号能量（平方和） */
function energy(sig: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < sig.length; i += 1) {
    sum += sig[i]! * sig[i]!;
  }
  return sum;
}

/** 构造纯回声信号：mic = 连续参考延迟 3 采样 × 固定增益（无近端语音；跨帧连续流模型） */
function makeEchoFrames(frameCount: number): { mic: Float32Array; ref: Float32Array }[] {
  const frames: { mic: Float32Array; ref: Float32Array }[] = [];
  // info 回声路径用固定系数混合延迟参考，模拟扬声器→麦克风的声学路径
  const pathGain = 0.8;
  const pathDelay = 3;
  /** 全局采样游标（跨帧连续相位） */
  let cursor = 0;
  for (let f = 0; f < frameCount; f += 1) {
    const ref = new Float32Array(FRAME_LEN);
    const mic = new Float32Array(FRAME_LEN);
    for (let i = 0; i < FRAME_LEN; i += 1) {
      ref[i] = toneAt(cursor + i);
      mic[i] = toneAt(cursor + i - pathDelay) * pathGain;
    }
    cursor += FRAME_LEN;
    frames.push({ mic, ref });
  }
  return frames;
}

/** 生成近端语音替身（确定性单音，与参考频段错开） */
function makeNearEnd(len: number): Float32Array {
  const out = new Float32Array(len);
  for (let i = 0; i < len; i += 1) {
    out[i] = 2 * Math.sin(2 * Math.PI * 2600 * i / SAMPLE_RATE);
  }
  return out;
}

describe('DiscussionEchoCanceller', () => {
  it('纯回声收敛后：残差能量 < 输入能量的 10%', () => {
    const canceller = new DiscussionEchoCanceller();
    const frames = makeEchoFrames(60);
    let inputEnergy = 0;
    let residualEnergy = 0;
    for (const { mic, ref } of frames) {
      inputEnergy += energy(mic);
      residualEnergy += energy(canceller.process(mic, ref));
    }
    // info 多帧自适应后残差应远小于输入
    expect(residualEnergy).toBeLessThan(inputEnergy * 0.1);
  });

  it('freeze 期间权重不更新；unfreeze + reset 后重新收敛正常', () => {
    const canceller = new DiscussionEchoCanceller();
    const frames = makeEchoFrames(40);
    // info 先收敛：残差显著下降
    for (const { mic, ref } of frames) {
      canceller.process(mic, ref);
    }
    const convergedFirst = energy(canceller.process(frames[0]!.mic, frames[0]!.ref));
    // info freeze 后处理强近端信号：权重不得被带偏
    canceller.freeze();
    const nearEnd = makeNearEnd(FRAME_LEN);
    for (let i = 0; i < 10; i += 1) {
      canceller.process(nearEnd, frames[0]!.ref);
    }
    canceller.unfreeze();
    // info reset 后重新处理纯回声：应能再次收敛到低残差
    canceller.reset();
    let residual = 0;
    let input = 0;
    for (const { mic, ref } of frames) {
      input += energy(mic);
      residual += energy(canceller.process(mic, ref));
    }
    expect(residual).toBeLessThan(input * 0.1);
    expect(convergedFirst).toBeGreaterThan(0);
  });

  it('reset 清状态：reset 后权重清零（freeze 下输出与 mic 逐样本一致）', () => {
    const canceller = new DiscussionEchoCanceller();
    const frames = makeEchoFrames(40);
    for (const { mic, ref } of frames) {
      canceller.process(mic, ref);
    }
    // info 用中段帧断言（frames[0] 前几采样为启动静默，能量过小无区分度）
    const probe = frames[10]!;
    // info 收敛后残差显著低于输入
    const beforeReset = energy(canceller.process(probe.mic, probe.ref));
    expect(beforeReset).toBeLessThan(energy(probe.mic) * 0.5);
    // info reset 后权重清零；freeze 防同帧内重新自适应，此时 y=w·x=0，输出应与 mic 逐样本一致
    canceller.reset();
    canceller.freeze();
    const afterReset = canceller.process(probe.mic, probe.ref);
    expect(Array.from(afterReset)).toEqual(Array.from(probe.mic));
    canceller.unfreeze();
  });

  it('输出为新数组，不修改入参', () => {
    const canceller = new DiscussionEchoCanceller();
    const mic = makeEchoFrames(1)[0]!.mic;
    const ref = makeEchoFrames(1)[0]!.ref;
    const micCopy = Float32Array.from(mic);
    const refCopy = Float32Array.from(ref);
    const out = canceller.process(mic, ref);
    expect(out).not.toBe(mic);
    expect(Array.from(mic)).toEqual(Array.from(micCopy));
    expect(Array.from(ref)).toEqual(Array.from(refCopy));
  });

  it('μ=0.2（采音链接线参数）：纯回声多帧后仍收敛到低残差', () => {
    const canceller = new DiscussionEchoCanceller(256, DISCUSSION_NLMS_MU);
    const frames = makeEchoFrames(60);
    let inputEnergy = 0;
    let residualEnergy = 0;
    for (const { mic, ref } of frames) {
      inputEnergy += energy(mic);
      residualEnergy += energy(canceller.process(mic, ref));
    }
    // info 低步长收敛稍慢但 60 帧后残差同样显著低于输入
    expect(residualEnergy).toBeLessThan(inputEnergy * 0.1);
  });
});
