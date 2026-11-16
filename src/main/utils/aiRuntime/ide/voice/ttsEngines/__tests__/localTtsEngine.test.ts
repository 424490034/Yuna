/**
 * 本地模型语音引擎单测（未就绪、WAV 编码、音色透传）
 * @jest-environment node
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createLocalTtsEngine, encodeWav, extractRawAudio, rateToTempo } from '../localTtsEngine';
import type { TtsVoiceParams } from '../../../../../../../shared/ide/voiceTtsSettings';

/** 基础入口参数 */
function makeProfile(overrides: Partial<TtsVoiceParams> = {}): TtsVoiceParams {
  return {
    engine: 'local',
    edgeVoice: 'zh-CN-XiaoxiaoNeural',
    localTtsModel: 'mms-en',
    localTtsVoice: '',
    systemVoice: '',
    rate: null,
    volume: 100,
    ...overrides,
  };
}

describe('encodeWav', () => {
  it('写入合法 RIFF/WAVE 头与 16-bit PCM 数据', () => {
    const wav = encodeWav(new Float32Array([0, 0.5, -0.5]), 16_000);
    expect(wav.subarray(0, 4).toString('ascii')).toBe('RIFF');
    expect(wav.subarray(8, 12).toString('ascii')).toBe('WAVE');
    expect(wav.readUInt32LE(24)).toBe(16_000);
    expect(wav.readUInt16LE(34)).toBe(16);
    expect(wav.readUInt32LE(40)).toBe(6);
    expect(wav.length).toBe(50);
  });

  it('按音量缩放 PCM 样本', () => {
    const full = encodeWav(new Float32Array([0.5]), 16_000);
    const half = encodeWav(new Float32Array([0.5]), 16_000, 50);
    expect(half.readInt16LE(44)).toBe(Math.round(full.readInt16LE(44) / 2));
  });

  it('解析 pipeline 结果中的音频与采样率', () => {
    const samples = new Float32Array([0.1, 0.2]);
    expect(extractRawAudio({ audio: samples, sampling_rate: 24_000 })).toEqual({
      samples,
      sampleRate: 24_000,
    });
    expect(extractRawAudio([{ audio: samples, sampling_rate: 16_000 }])).toEqual({
      samples,
      sampleRate: 16_000,
    });
  });

  it('无法识别的结果抛 LOCAL_TTS_FAILED', () => {
    expect(() => extractRawAudio({ foo: 1 })).toThrow(
      expect.objectContaining({ code: 'LOCAL_TTS_FAILED' }),
    );
  });
});

describe('localTtsEngine', () => {
  it('未就绪抛 LOCAL_TTS_NOT_READY 且不播放', async () => {
    const play = jest.fn().mockResolvedValue(undefined);
    const engine = createLocalTtsEngine({
      isReady: () => false,
      play,
      tempDir: () => os.tmpdir(),
    });
    await expect(engine.speak({ text: '你好', profile: makeProfile() })).rejects.toMatchObject({
      code: 'LOCAL_TTS_NOT_READY',
    });
    expect(play).not.toHaveBeenCalled();
  });

  it('就绪后生成 WAV 并播放，MMS 不透传 voice', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'local-tts-'));
    const pipeline = jest.fn().mockResolvedValue({
      audio: new Float32Array([0, 0.25, -0.25]),
      sampling_rate: 16_000,
    });
    const loadPipeline = jest.fn().mockResolvedValue(pipeline);
    let played = Buffer.alloc(0);
    const play = jest.fn().mockImplementation(async (filePath: string) => {
      played = await fs.promises.readFile(filePath);
    });
    const engine = createLocalTtsEngine({
      isReady: () => true,
      loadPipeline,
      play,
      tempDir: () => tempDir,
    });

    await engine.speak({
      text: '本地朗读',
      profile: makeProfile({ localTtsVoice: 'zf_xiaobei' }),
    });

    expect(pipeline).toHaveBeenCalledWith('本地朗读', {});
    expect(played.subarray(0, 4).toString('ascii')).toBe('RIFF');
  });

  it('stop 后丢弃在途推理结果且不播放', async () => {
    let resolvePipeline: ((value: unknown) => void) | undefined;
    const pipeline = jest.fn(
      () => new Promise<unknown>((resolve) => {
        resolvePipeline = resolve;
      }),
    );
    const play = jest.fn().mockResolvedValue(undefined);
    const engine = createLocalTtsEngine({
      isReady: () => true,
      loadPipeline: jest.fn().mockResolvedValue(pipeline),
      play,
      stopPlayback: jest.fn(),
      tempDir: () => os.tmpdir(),
    });

    const pending = engine.speak({ text: '待丢弃', profile: makeProfile() });
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    engine.stop();
    resolvePipeline?.({ audio: new Float32Array([0.1]), sampling_rate: 16_000 });

    await expect(pending).rejects.toMatchObject({ code: 'TTS_ABORTED' });
    expect(play).not.toHaveBeenCalled();
  });

  it('不支持 voice 的模型不传 voice，失败包装为 LOCAL_TTS_FAILED', async () => {
    const pipeline = jest.fn().mockRejectedValue(new Error('no speaker'));
    const engine = createLocalTtsEngine({
      isReady: () => true,
      loadPipeline: jest.fn().mockResolvedValue(pipeline),
      play: jest.fn().mockResolvedValue(undefined),
      tempDir: () => os.tmpdir(),
    });
    await expect(
      engine.speak({
        text: '你好',
        profile: makeProfile({ localTtsModel: 'mms-en', localTtsVoice: 'ignored' }),
      }),
    ).rejects.toMatchObject({ code: 'LOCAL_TTS_FAILED' });
    expect(pipeline).toHaveBeenCalledWith('你好', {});
  });
});

describe('rateToTempo 语速映射', () => {
  it('未设置/0 不变速', () => {
    expect(rateToTempo(null)).toBeNull();
    expect(rateToTempo(undefined)).toBeNull();
    expect(rateToTempo(0)).toBeNull();
  });

  it('按 -10~10 对称映射到 0.5~2.0 倍并夹取', () => {
    expect(rateToTempo(10)).toBe(2);
    expect(rateToTempo(-10)).toBe(0.5);
    expect(rateToTempo(5)).toBe(1.5);
    expect(rateToTempo(-5)).toBeCloseTo(1 / 1.5);
    expect(rateToTempo(-20)).toBe(0.5);
  });
});

describe('localTtsEngine cache', () => {
  it('reuses cached wav for identical text and parameters', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'local-tts-'));
    const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tts-cache-'));
    const pipeline = jest.fn().mockResolvedValue({
      audio: new Float32Array([0, 0.25, -0.25]),
      sampling_rate: 16_000,
    });
    const play = jest.fn().mockResolvedValue(undefined);
    const engine = createLocalTtsEngine({
      isReady: () => true,
      loadPipeline: jest.fn().mockResolvedValue(pipeline),
      play,
      stopPlayback: jest.fn(),
      tempDir: () => tempDir,
      cacheDir: () => cacheDir,
      cachePolicy: () => ({ enabled: true, limitBytes: 10 * 1024 * 1024 }),
    });
    const profile = makeProfile();

    await engine.speak({ text: 'cache-me', profile });
    await engine.speak({ text: 'cache-me', profile });

    expect(pipeline).toHaveBeenCalledTimes(1);
    expect(play).toHaveBeenCalledTimes(2);
    expect(play.mock.calls[1][0]).not.toBe(play.mock.calls[0][0]);
    expect(fs.readdirSync(cacheDir)).toHaveLength(1);
  });
});
