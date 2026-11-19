/**
 * Kokoro 本地语音引擎单测（未安装、分片合成、中断、串行、失败）
 *
 * @jest-environment node
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { TtsVoiceParams } from '../../../../../../../shared/ide/voiceTtsSettings';
import { splitKokoroChunks } from '../kokoroChunks';
import { createKokoroTtsEngine } from '../kokoroTtsEngine';

/** 构造 Kokoro 入口参数 */
function makeProfile(overrides: Partial<TtsVoiceParams> = {}): TtsVoiceParams {
  return {
    engine: 'local',
    edgeVoice: 'zh-CN-XiaoxiaoNeural',
    localTtsModel: 'kokoro',
    localTtsVoice: '',
    systemVoice: '',
    rate: null,
    volume: 100,
    ...overrides,
  };
}

/** 构造成功合成结果 */
function makeAudio(sample = 0.25): { audio: Float32Array; sampling_rate: number } {
  return { audio: new Float32Array([sample]), sampling_rate: 24_000 };
}

/** 轮询等待条件成立（最多约 200ms） */
async function waitUntil(check: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (check()) {
      return;
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 2));
  }
  throw new Error('waitUntil timeout');
}

describe('splitKokoroChunks', () => {
  it('按行与句末标点切分并保持顺序', () => {
    expect(splitKokoroChunks('First line. Second line!\nThird line?')).toEqual([
      'First line. Second line!',
      'Third line?',
    ]);
  });

  it('超长句按上限硬切', () => {
    const chunks = splitKokoroChunks('abcdefghij', 4);
    expect(chunks).toEqual(['abcd', 'efgh', 'ij']);
  });
});

describe('Kokoro 引擎', () => {
  it('模型未安装抛 LOCAL_TTS_NOT_READY 且不加载、不播放', async () => {
    const loadPipeline = jest.fn();
    const play = jest.fn().mockResolvedValue(undefined);
    const engine = createKokoroTtsEngine({
      isReady: () => false,
      loadPipeline,
      play,
      tempDir: () => os.tmpdir(),
    });

    await expect(
      engine.speak({ text: 'Hello', profile: makeProfile() }),
    ).rejects.toMatchObject({ code: 'LOCAL_TTS_NOT_READY' });
    expect(loadPipeline).not.toHaveBeenCalled();
    expect(play).not.toHaveBeenCalled();
  });

  it('分片逐片合成并播放，音色语速与顺序正确', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kokoro-tts-'));
    const pipeline = jest
      .fn()
      .mockResolvedValueOnce(makeAudio(0.1))
      .mockResolvedValueOnce(makeAudio(0.2));
    const playedSamples: number[] = [];
    const play = jest.fn().mockImplementation(async (filePath: string) => {
      const wav = await fs.promises.readFile(filePath);
      playedSamples.push(wav.readInt16LE(44));
      expect(wav.subarray(0, 4).toString('ascii')).toBe('RIFF');
      expect(wav.readUInt32LE(24)).toBe(24_000);
      expect(wav.readUInt32LE(40)).toBe(2);
    });
    const engine = createKokoroTtsEngine({
      isReady: () => true,
      loadPipeline: jest.fn().mockResolvedValue(pipeline),
      play,
      tempDir: () => tempDir,
    });

    await engine.speak({
      text: 'First sentence.\nSecond sentence!',
      profile: makeProfile({ localTtsVoice: 'af_bella', rate: 5 }),
    });

    expect(pipeline).toHaveBeenCalledTimes(2);
    expect(pipeline).toHaveBeenNthCalledWith(1, 'First sentence.', {
      voice: 'af_bella',
      speed: 1.5,
    });
    expect(pipeline).toHaveBeenNthCalledWith(2, 'Second sentence!', {
      voice: 'af_bella',
      speed: 1.5,
    });
    expect(playedSamples).toEqual([3277, 6553]);
  });

  it('首片合成完成即开始播放，不等后续分片', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kokoro-tts-'));
    const resolvers: Array<(value: unknown) => void> = [];
    const pipeline = jest.fn(
      () =>
        new Promise<unknown>((resolve) => {
          resolvers.push(resolve);
        }),
    );
    const play = jest.fn().mockResolvedValue(undefined);
    const engine = createKokoroTtsEngine({
      isReady: () => true,
      loadPipeline: jest.fn().mockResolvedValue(pipeline),
      play,
      tempDir: () => tempDir,
    });

    const pending = engine.speak({
      text: 'First sentence.\nSecond sentence!',
      profile: makeProfile(),
    });
    await waitUntil(() => resolvers.length >= 1);
    resolvers[0](makeAudio());
    await waitUntil(() => play.mock.calls.length >= 1);
    expect(pipeline).toHaveBeenCalledTimes(2);
    expect(resolvers.length).toBeGreaterThanOrEqual(2);
    resolvers[1](makeAudio());
    await pending;
    expect(play).toHaveBeenCalledTimes(2);
  });

  it('中断后丢弃在途结果且不播放', async () => {
    let resolvePipeline: ((value: unknown) => void) | undefined;
    const pipeline = jest.fn(
      () =>
        new Promise<unknown>((resolve) => {
          resolvePipeline = resolve;
        }),
    );
    const play = jest.fn().mockResolvedValue(undefined);
    const engine = createKokoroTtsEngine({
      isReady: () => true,
      loadPipeline: jest.fn().mockResolvedValue(pipeline),
      play,
      stopPlayback: jest.fn(),
      tempDir: () => os.tmpdir(),
    });

    const pending = engine.speak({ text: 'Pending text.', profile: makeProfile() });
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    engine.stop();
    resolvePipeline?.(makeAudio());

    await expect(pending).rejects.toMatchObject({ code: 'TTS_ABORTED' });
    expect(play).not.toHaveBeenCalled();
  });

  it('并发调用串行执行，前一段完成后再合成下一段', async () => {
    const resolvers: Array<(value: unknown) => void> = [];
    const pipeline = jest.fn(
      () =>
        new Promise<unknown>((resolve) => {
          resolvers.push(resolve);
        }),
    );
    const engine = createKokoroTtsEngine({
      isReady: () => true,
      loadPipeline: jest.fn().mockResolvedValue(pipeline),
      play: jest.fn().mockResolvedValue(undefined),
      tempDir: () => os.tmpdir(),
    });

    const first = engine.speak({ text: 'First.', profile: makeProfile() });
    const second = engine.speak({ text: 'Second.', profile: makeProfile() });
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(pipeline).toHaveBeenCalledTimes(1);

    resolvers[0](makeAudio());
    await first;
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(pipeline).toHaveBeenCalledTimes(2);

    resolvers[1](makeAudio());
    await second;
  });

  it('推理失败包装为 LOCAL_TTS_FAILED', async () => {
    const engine = createKokoroTtsEngine({
      isReady: () => true,
      loadPipeline: jest.fn().mockResolvedValue(
        jest.fn().mockRejectedValue(new Error('onnx failed')),
      ),
      play: jest.fn().mockResolvedValue(undefined),
      tempDir: () => os.tmpdir(),
    });

    await expect(
      engine.speak({ text: 'Hello.', profile: makeProfile() }),
    ).rejects.toMatchObject({ code: 'LOCAL_TTS_FAILED' });
  });
});

describe('Kokoro 连续 PCM 流', () => {
  it('有订阅者时按分片推送连续 PCM，不再写 WAV', async () => {
    const pipeline = jest
      .fn()
      .mockResolvedValueOnce(makeAudio(0.1))
      .mockResolvedValueOnce(makeAudio(0.2));
    const play = jest.fn().mockResolvedValue(undefined);
    const pcmStream = {
      hasClient: jest.fn(() => true),
      start: jest.fn(() => true),
      push: jest.fn((_samples: Float32Array) => true),
      end: jest.fn(),
      stop: jest.fn(),
    };
    const engine = createKokoroTtsEngine({
      isReady: () => true,
      loadPipeline: jest.fn().mockResolvedValue(pipeline),
      play,
      pcmStream,
      tempDir: () => os.tmpdir(),
    });

    await engine.speak({
      text: 'First sentence.\nSecond sentence!',
      profile: makeProfile({ volume: 50 }),
    });

    expect(play).not.toHaveBeenCalled();
    expect(pcmStream.start).toHaveBeenCalledWith(24_000);
    expect(pcmStream.push).toHaveBeenCalledTimes(2);
    expect(pcmStream.end).toHaveBeenCalledTimes(1);
    // info 音量在入流前缩放：0.1 * 0.5
    const firstChunk = pcmStream.push.mock.calls[0][0] as Float32Array;
    expect(firstChunk[0]).toBeCloseTo(0.05);
  });

  it('PCM 流启动失败时回退 WAV 分片', async () => {
    const play = jest.fn().mockResolvedValue(undefined);
    const pcmStream = {
      hasClient: jest.fn(() => true),
      start: jest.fn(() => false),
      push: jest.fn((_samples: Float32Array) => true),
      end: jest.fn(),
      stop: jest.fn(),
    };
    const engine = createKokoroTtsEngine({
      isReady: () => true,
      loadPipeline: jest.fn().mockResolvedValue(jest.fn().mockResolvedValue(makeAudio())),
      play,
      pcmStream,
      tempDir: () => os.tmpdir(),
    });

    await engine.speak({ text: 'Fallback sentence.', profile: makeProfile() });
    expect(pcmStream.push).not.toHaveBeenCalled();
    expect(play).toHaveBeenCalledTimes(1);
  });
});
