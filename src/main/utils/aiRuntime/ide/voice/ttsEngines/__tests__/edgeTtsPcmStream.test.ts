/**
 * Edge 引擎连续 PCM 通道测试：有订阅者走流、无订阅者回退、停止与避让
 *
 * @jest-environment node
 */

jest.mock('fluent-ffmpeg', () => {
  /** 假转码器：直接复制文件内容（真实 wav 由用例注入） */
  const ffmpegMock = (): {
    audioFrequency: () => unknown;
    audioChannels: () => unknown;
    audioCodec: () => unknown;
    format: () => unknown;
    audioFilters: () => unknown;
    on: (event: string, handler: () => void) => unknown;
    save: (out: string) => void;
  } => {
    const chain: Record<string, unknown> = {};
    const self = {
      audioFrequency: () => self,
      audioChannels: () => self,
      audioCodec: () => self,
      format: () => self,
      audioFilters: () => self,
      on: (event: string, handler: () => void) => {
        chain[event] = handler;
        return self;
      },
      save: (out: string) => {
        setTimeout(() => {
          (chain.end as () => void)?.();
        }, 0);
        void out;
      },
    };
    return self;
  };
  return { __esModule: true, default: ffmpegMock };
});

import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createEdgeTtsEngine, type EdgeTtsEngineDeps } from '../edgeTtsEngine';
import { decodePcmWav, encodeWav } from '../ttsWav';
import type { TtsSpeakContext } from '../types';

/** 构造朗读上下文 */
function buildContext(text: string, volume = 100): TtsSpeakContext {
  return {
    text,
    profile: {
      engine: 'edge',
      edgeVoice: 'zh-CN-XiaoxiaoNeural',
      localTtsModel: 'kokoro',
      localTtsVoice: '',
      systemVoice: '',
      rate: null,
      volume,
    },
  };
}

/** 构造连续流替身（记录调用顺序） */
function makePcmStream(hasClient: boolean) {
  const calls: string[] = [];
  const pushed: Float32Array[] = [];
  return {
    calls,
    pushed,
    api: {
      hasClient: () => hasClient,
      start: (sampleRate: number) => {
        calls.push(`start:${sampleRate}`);
        return true;
      },
      push: (samples: Float32Array) => {
        calls.push('push');
        pushed.push(samples);
        return true;
      },
      end: () => {
        calls.push('end');
      },
      stop: () => {
        calls.push('stop');
      },
    },
  };
}

describe('Edge 引擎连续 PCM 通道', () => {
  /** 临时目录 */
  let tmpDir = '';
  /** 简短 wav（320 样本 @16kHz = 20ms，避免等待过久） */
  let shortWavBase64 = '';

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'edge-pcm-'));
    const samples = new Float32Array(320);
    for (let index = 0; index < samples.length; index += 1) {
      samples[index] = Math.sin((2 * Math.PI * 400 * index) / 16_000) * 0.2;
    }
    shortWavBase64 = encodeWav(samples, 16_000, 100).toString('base64');
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  /** 构造引擎：转码产出真实可解析 wav */
  function makeEngine(
    pcmStream: EdgeTtsEngineDeps['pcmStream'],
    play: jest.Mock,
  ) {
    /** 假合成：返回占位 mp3 */
    const synthesize = jest.fn().mockResolvedValue(Buffer.from('mp3'));
    /** 假转码：直接写真实 wav，供 PCM 解码使用 */
    const convert = jest.fn(async (_input: string, output: string) => {
      await fs.writeFile(output, Buffer.from(shortWavBase64, 'base64'));
    });
    const engine = createEdgeTtsEngine({
      synthesize,
      convert,
      play,
      stopPlayback: () => undefined,
      tempDir: () => tmpDir,
      cacheDir: () => path.join(tmpDir, 'cache'),
      cachePolicy: () => ({ enabled: false, limitBytes: 0 }),
      ...(pcmStream ? { pcmStream } : {}),
    });
    return { engine, synthesize, convert };
  }

  it('有订阅者时推送连续流且不走 WAV 播放', async () => {
    const stream = makePcmStream(true);
    const play = jest.fn().mockResolvedValue(undefined);
    const { engine } = makeEngine(stream.api, play);

    await engine.speak(buildContext('连续流测试文本。'));

    expect(play).not.toHaveBeenCalled();
    expect(stream.calls).toEqual(['start:16000', 'push', 'end']);
    // info 推送样本应与合成结果一致（20ms 静音/正弦）
    expect(stream.pushed[0]?.length).toBe(320);
  });

  it('无订阅者时回退 WAV 播放', async () => {
    const stream = makePcmStream(false);
    const play = jest.fn().mockResolvedValue(undefined);
    const { engine } = makeEngine(stream.api, play);

    await engine.speak(buildContext('回退播放测试文本。'));

    expect(play).toHaveBeenCalledTimes(1);
    expect(stream.calls).toEqual([]);
  });

  it('推送失败时结束流并回退 WAV 播放', async () => {
    const calls: string[] = [];
    const play = jest.fn().mockResolvedValue(undefined);
    const { engine } = makeEngine(
      {
        hasClient: () => true,
        start: () => {
          calls.push('start');
          return true;
        },
        push: () => false,
        end: () => {
          calls.push('end');
        },
        stop: () => undefined,
      },
      play,
    );

    await engine.speak(buildContext('推送失败回退测试。'));

    expect(calls).toEqual(['start', 'end']);
    expect(play).toHaveBeenCalledTimes(1);
  });

  it('wav 无法解析时回退 WAV 播放', async () => {
    const stream = makePcmStream(true);
    const play = jest.fn().mockResolvedValue(undefined);
    const synthesize = jest.fn().mockResolvedValue(Buffer.from('mp3'));
    /** 假转码：写出非法内容，触发解码失败 */
    const convert = jest.fn(async (_input: string, output: string) => {
      await fs.writeFile(output, Buffer.from('not-a-wav'));
    });
    const engine = createEdgeTtsEngine({
      synthesize,
      convert,
      play,
      stopPlayback: () => undefined,
      tempDir: () => tmpDir,
      cacheDir: () => path.join(tmpDir, 'cache'),
      cachePolicy: () => ({ enabled: false, limitBytes: 0 }),
      pcmStream: stream.api,
    });

    await engine.speak(buildContext('非法音频回退测试。'));

    expect(play).toHaveBeenCalledTimes(1);
    expect(stream.calls).toEqual([]);
  });

  it('stop 时向连续流下发 stop 并中断在途等待', async () => {
    const stream = makePcmStream(true);
    const play = jest.fn().mockResolvedValue(undefined);
    /** 长音频（3 秒），确保 speak 仍在等待排程结束 */
    const longSamples = new Float32Array(48_000);
    shortWavBase64 = encodeWav(longSamples, 16_000, 100).toString('base64');
    const { engine } = makeEngine(stream.api, play);

    const speaking = engine.speak(buildContext('长时间播放以便中断。'));
    // info 等待进入排程等待态
    await new Promise<void>((resolve) => setTimeout(resolve, 60));
    engine.stop();

    await expect(speaking).rejects.toMatchObject({ code: 'TTS_ABORTED' });
    expect(stream.calls).toContain('stop');
    expect(play).not.toHaveBeenCalled();
  });

  it('decodePcmWav 能解析 encodeWav 的结果', () => {
    const samples = new Float32Array([0, 0.5, -0.5]);
    const decoded = decodePcmWav(encodeWav(samples, 24_000));
    expect(decoded.sampleRate).toBe(24_000);
    expect(decoded.samples.length).toBe(3);
    expect(decoded.samples[1]).toBeCloseTo(0.5, 3);
  });
});
