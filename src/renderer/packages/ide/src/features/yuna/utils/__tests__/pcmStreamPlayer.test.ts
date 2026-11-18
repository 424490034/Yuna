/**
 * 连续 PCM 播放器：分片解码、连续排程、增益与停止
 *
 * @jest-environment node
 */

import { decodePcmChunk, PcmStreamPlayer } from '../pcmStreamPlayer';

/** 增益参数替身 */
class FakeGainParam {
  setTargetAtTime = jest.fn();
}

/** 增益节点替身 */
class FakeGainNode {
  gain = new FakeGainParam();
  connect = jest.fn();
}

/** 音频缓冲替身 */
class FakeAudioBuffer {
  duration: number;
  data: Float32Array;

  constructor(length: number, sampleRate: number) {
    this.duration = length / sampleRate;
    this.data = new Float32Array(length);
  }

  getChannelData = jest.fn(() => this.data);
}

/** 音源替身 */
class FakeSource {
  buffer: FakeAudioBuffer | null = null;
  onended: (() => void) | null = null;
  connect = jest.fn();
  start = jest.fn();
  stop = jest.fn();
}

/** 音频上下文替身 */
class FakeAudioContext {
  currentTime = 10;
  state: AudioContextState = 'running';
  destination = {};
  sources: FakeSource[] = [];
  gainNode = new FakeGainNode();
  createGain = jest.fn(() => this.gainNode);
  createBuffer = jest.fn((channels: number, length: number, rate: number) => new FakeAudioBuffer(length, rate));
  createBufferSource = jest.fn(() => {
    const source = new FakeSource();
    this.sources.push(source);
    return source;
  });
  resume = jest.fn(async () => undefined);
  close = jest.fn(async () => {
    this.state = 'closed';
  });
}

/** Int16 样本编码为 base64 */
function encodePcm(samples: number[]): string {
  const buffer = Buffer.alloc(samples.length * 2);
  samples.forEach((value, index) => buffer.writeInt16LE(value, index * 2));
  return buffer.toString('base64');
}

describe('decodePcmChunk', () => {
  it('按小端 Int16 还原为 Float32', () => {
    const decoded = decodePcmChunk(encodePcm([0, 16384, -16384]));
    expect(decoded[0]).toBe(0);
    expect(decoded[1]).toBeCloseTo(0.5);
    expect(decoded[2]).toBeCloseTo(-0.5);
  });
});

describe('PcmStreamPlayer', () => {
  it('分片连续排程且不重置时间线', () => {
    const context = new FakeAudioContext();
    const player = new PcmStreamPlayer({ createContext: () => context as unknown as AudioContext });
    const chunk = encodePcm(new Array(240).fill(0));

    player.handle({ type: 'start', sampleRate: 24_000 });
    expect(player.scheduledUntil).toBeCloseTo(10.02);
    player.handle({ type: 'chunk', data: chunk });
    player.handle({ type: 'chunk', data: chunk });

    expect(context.sources).toHaveLength(2);
    expect(context.sources[0].start).toHaveBeenCalledWith(10.02);
    expect(context.sources[1].start).toHaveBeenCalledWith(10.03);
    expect(player.scheduledUntil).toBeCloseTo(10.04);

    // info 分片合成重复 start 不切断已排程时间线
    player.handle({ type: 'start', sampleRate: 24_000 });
    expect(player.scheduledUntil).toBeCloseTo(10.04);
  });

  it('增益调整与停止立即生效', () => {
    const context = new FakeAudioContext();
    const player = new PcmStreamPlayer({ createContext: () => context as unknown as AudioContext });
    player.handle({ type: 'start', sampleRate: 24_000 });
    player.handle({ type: 'chunk', data: encodePcm([1000]) });
    player.handle({ type: 'gain', gain: 0.25 });
    expect(context.gainNode.gain.setTargetAtTime).toHaveBeenLastCalledWith(0.25, 10, 0.02);

    player.handle({ type: 'stop' });
    expect(context.sources[0].stop).toHaveBeenCalled();
    expect(player.scheduledUntil).toBe(0);
  });

  it('无 AudioContext 时安全忽略', () => {
    const player = new PcmStreamPlayer({ createContext: () => null });
    expect(() => {
      player.handle({ type: 'start', sampleRate: 24_000 });
      player.handle({ type: 'chunk', data: encodePcm([0]) });
      player.setGain(0.5);
      player.stop();
    }).not.toThrow();
  });
});
