/**
 * TTS 帧级 PCM 流桥接单测：帧序、背压等待与中断。
 *
 * @jest-environment node
 */

import {
  streamTtsAudioToPcm,
  TtsPcmStreamError,
  type PcmFrameStreamSink,
  type PcmFrameTranscoder,
  type PcmTranscoderFactory,
} from '../ttsPcmFrameStream';

/** 记录顺序的测试接收端 */
function createSink(options: { pushResult?: (index: number) => boolean } = {}): {
  sink: PcmFrameStreamSink;
  events: string[];
  frames: Float32Array[];
  drainCalls: number;
} {
  const events: string[] = [];
  const frames: Float32Array[] = [];
  let pushIndex = 0;
  const state = {
    events,
    frames,
    drainCalls: 0,
  };
  const sink: PcmFrameStreamSink = {
    start(sampleRate) {
      events.push(`start:${sampleRate}`);
      return true;
    },
    push(samples) {
      frames.push(samples);
      const accepted = options.pushResult ? options.pushResult(pushIndex) : true;
      pushIndex += 1;
      events.push(accepted ? 'push' : 'push-blocked');
      return accepted;
    },
    end() {
      events.push('end');
    },
    stop() {
      events.push('stop');
    },
    async awaitDrain() {
      state.drainCalls += 1;
      events.push('drain');
    },
  };
  return { sink, events, frames, get drainCalls() {
    return state.drainCalls;
  } };
}

/** 假转码器：每块音频映射为一片采样 */
function createFakeTranscoderFactory(
  behavior: { failEnd?: boolean } = {},
): { factory: PcmTranscoderFactory; aborted: () => boolean } {
  let aborted = false;
  const factory: PcmTranscoderFactory = (onSamples) => {
    const transcoder: PcmFrameTranscoder = {
      write(chunk: Buffer): boolean {
        onSamples(new Float32Array([chunk[0] / 100]));
        return true;
      },
      end(): void {
        if (behavior.failEnd) {
          throw new Error('end boom');
        }
      },
      abort(): void {
        aborted = true;
      },
      drained(): Promise<void> {
        return Promise.resolve();
      },
      done(): Promise<void> {
        return behavior.failEnd ? Promise.reject(new Error('done boom')) : Promise.resolve();
      },
    };
    return transcoder;
  };
  return { factory, aborted: () => aborted };
}

describe('TTS 帧级 PCM 流桥接', () => {
  it('按合成到达顺序推送帧并结束流', async () => {
    const { sink, events, frames } = createSink();
    const { factory } = createFakeTranscoderFactory();
    const result = await streamTtsAudioToPcm({
      synthesize: async (onChunk) => {
        onChunk(Buffer.from([10]));
        onChunk(Buffer.from([20]));
        onChunk(Buffer.from([30]));
      },
      sink,
      createTranscoder: factory,
      sampleRate: 16_000,
    });

    expect(result).toEqual({ started: true, frames: 3, samples: 3 });
    expect(events).toEqual(['start:16000', 'push', 'push', 'push', 'end']);
    const values = frames.map((frame) => frame[0]);
    expect(values).toHaveLength(3);
    expect(values[0]).toBeCloseTo(0.1, 4);
    expect(values[1]).toBeCloseTo(0.2, 4);
    expect(values[2]).toBeCloseTo(0.3, 4);
  });

  it('下游背压时等待排空后再推送下一帧', async () => {
    const { sink, events } = createSink({ pushResult: (index) => index !== 0 });
    const { factory } = createFakeTranscoderFactory();
    await streamTtsAudioToPcm({
      synthesize: async (onChunk) => {
        onChunk(Buffer.from([10]));
        onChunk(Buffer.from([20]));
      },
      sink,
      createTranscoder: factory,
    });

    expect(events).toEqual([
      'start:16000',
      'push-blocked',
      'drain',
      'push',
      'end',
    ]);
  });

  it('无订阅者时不启动合成并终止转码器', async () => {
    const { sink } = createSink();
    sink.start = () => false;
    const { factory, aborted } = createFakeTranscoderFactory();
    let synthesized = false;
    const result = await streamTtsAudioToPcm({
      synthesize: async () => {
        synthesized = true;
      },
      sink,
      createTranscoder: factory,
    });

    expect(result.started).toBe(false);
    expect(synthesized).toBe(false);
    expect(aborted()).toBe(true);
  });

  it('已发帧后合成中断：结束流并携带已发帧数，避免回退重播', async () => {
    const { sink, events } = createSink();
    const { factory, aborted } = createFakeTranscoderFactory();
    await expect(
      streamTtsAudioToPcm({
        synthesize: async (onChunk) => {
          onChunk(Buffer.from([10]));
          // info 让输入泵先写出首块，再模拟连接中断
          await new Promise<void>((resolve) => setTimeout(resolve, 0));
          throw new Error('ws boom');
        },
        sink,
        createTranscoder: factory,
      }),
    ).rejects.toMatchObject({ framesEmitted: 1 });

    expect(aborted()).toBe(true);
    expect(events).toContain('end');
  });

  it('未发帧时失败：不上报 started，交由调用方回退整段合成', async () => {
    const { sink } = createSink();
    const { factory } = createFakeTranscoderFactory();
    const error = await streamTtsAudioToPcm({
      synthesize: async () => {
        throw new Error('ws boom');
      },
      sink,
      createTranscoder: factory,
    }).catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(TtsPcmStreamError);
    expect((error as TtsPcmStreamError).framesEmitted).toBe(0);
  });
});
