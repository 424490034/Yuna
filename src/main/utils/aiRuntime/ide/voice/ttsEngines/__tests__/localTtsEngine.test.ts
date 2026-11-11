/**
 * 本地模型语音引擎单测（未就绪、WAV 编码、音色透传）
 * @jest-environment node
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createLocalTtsEngine, encodeWav, extractRawAudio } from '../localTtsEngine';
import type { VoiceTtsSettings } from '../../../../../../../shared/ide/voiceTtsSettings';

/** 基础设置 */
function makeSettings(overrides: Partial<VoiceTtsSettings> = {}): VoiceTtsSettings {
  return {
    ttsEngine: 'local',
    edgeVoice: 'zh-CN-XiaoxiaoNeural',
    localTtsModel: 'kokoro',
    localTtsVoice: '',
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
    await expect(engine.speak({ text: '你好', settings: makeSettings() })).rejects.toMatchObject({
      code: 'LOCAL_TTS_NOT_READY',
    });
    expect(play).not.toHaveBeenCalled();
  });

  it('就绪后生成 WAV 并播放，kokoro 透传 voice', async () => {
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
      settings: makeSettings({ localTtsVoice: 'zf_xiaobei' }),
    });

    expect(pipeline).toHaveBeenCalledWith('本地朗读', { voice: 'zf_xiaobei' });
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

    const pending = engine.speak({ text: '待丢弃', settings: makeSettings() });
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
        settings: makeSettings({ localTtsModel: 'mms-en', localTtsVoice: 'ignored' }),
      }),
    ).rejects.toMatchObject({ code: 'LOCAL_TTS_FAILED' });
    expect(pipeline).toHaveBeenCalledWith('你好', {});
  });
});
