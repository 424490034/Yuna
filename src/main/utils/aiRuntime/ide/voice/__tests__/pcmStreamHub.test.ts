/**
 * PCM 流中枢：订阅广播、无订阅者回退、停止与增益
 *
 * @jest-environment node
 */

import {
  endPcmStream,
  getPcmStreamClientCount,
  hasPcmStreamClient,
  pushPcmStreamChunk,
  setPcmStreamGain,
  startPcmStream,
  stopPcmStream,
  subscribePcmStream,
} from '../pcmStreamHub';

describe('pcmStreamHub', () => {
  it('无订阅者时不推送并返回 false', () => {
    expect(hasPcmStreamClient()).toBe(false);
    expect(startPcmStream(24_000)).toBe(false);
    expect(pushPcmStreamChunk(new Float32Array([0.5]))).toBe(false);
    expect(setPcmStreamGain(0.3)).toBe(false);
  });

  it('订阅后按 start/chunk/end 顺序广播，停止与增益可下发', () => {
    const frames: Array<Record<string, unknown>> = [];
    const unsubscribe = subscribePcmStream({
      write: (frame) => {
        frames.push(frame as unknown as Record<string, unknown>);
      },
      close: () => undefined,
    });
    expect(getPcmStreamClientCount()).toBe(1);

    expect(startPcmStream(24_000)).toBe(true);
    expect(pushPcmStreamChunk(new Float32Array([0.5, -0.5]))).toBe(true);
    endPcmStream();
    setPcmStreamGain(0.25);
    stopPcmStream();

    expect(frames.map((frame) => frame.type)).toEqual([
      'start',
      'chunk',
      'end',
      'gain',
      'stop',
    ]);
    expect(frames[0]).toMatchObject({ type: 'start', sampleRate: 24_000 });
    expect(frames[3]).toMatchObject({ type: 'gain', gain: 0.25 });

    unsubscribe();
    expect(getPcmStreamClientCount()).toBe(0);
  });

  it('写入失败的客户端被剔除', () => {
    const close = jest.fn();
    const unsubscribe = subscribePcmStream({
      write: () => {
        throw new Error('broken');
      },
      close,
    });
    expect(setPcmStreamGain(0.5)).toBe(true);
    expect(close).toHaveBeenCalled();
    unsubscribe();
  });
});
