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

  it('分片串行合成并注入音色与语速', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kokoro-tts-'));
    const pipeline = jest.fn().mockResolvedValue(makeAudio());
    let played = Buffer.alloc(0);
    const play = jest.fn().mockImplementation(async (filePath: string) => {
      played = await fs.promises.readFile(filePath);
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
    expect(played.subarray(0, 4).toString('ascii')).toBe('RIFF');
    expect(played.readUInt32LE(24)).toBe(24_000);
    expect(played.readUInt32LE(40)).toBe(4);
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
