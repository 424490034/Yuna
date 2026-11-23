/**
 * Edge 帧级流式接线：有订阅者走流、未发帧失败回退整段 WAV。
 *
 * @jest-environment node
 */

import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createEdgeTtsEngine } from '../edgeTtsEngine';
import { encodeWav } from '../ttsWav';
import type { TtsSpeakContext } from '../types';
import type { PcmTranscoderFactory } from '../ttsPcmFrameStream';

/** 构造朗读上下文 */
function buildContext(text: string): TtsSpeakContext {
  return {
    text,
    profile: {
      engine: 'edge',
      edgeVoice: 'zh-CN-XiaoxiaoNeural',
      localTtsModel: 'kokoro',
      localTtsVoice: '',
      systemVoice: '',
      rate: null,
      volume: 100,
    },
  };
}

/** 帧转码器替身：每块音频产出一片采样 */
function createTranscoder(): PcmTranscoderFactory {
  return (onSamples) => ({
    write(chunk: Buffer): boolean {
      onSamples(new Float32Array([chunk[0] / 100]));
      return true;
    },
    end(): void {
      // info 无额外收尾
    },
    abort(): void {
      // info 无子进程
    },
    drained(): Promise<void> {
      return Promise.resolve();
    },
    done(): Promise<void> {
      return Promise.resolve();
    },
  });
}

/** 连续流替身 */
function createStream() {
  const calls: string[] = [];
  return {
    calls,
    api: {
      hasClient: () => true,
      start: (sampleRate: number) => {
        calls.push(`start:${sampleRate}`);
        return true;
      },
      push: () => {
        calls.push('push');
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

describe('Edge 帧级流式接线', () => {
  let tmpDir = '';

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'edge-frame-'));
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('有订阅者时按块推送并结束流，不走 WAV 播放', async () => {
    const stream = createStream();
    const play = jest.fn().mockResolvedValue(undefined);
    const engine = createEdgeTtsEngine({
      synthesize: jest.fn().mockResolvedValue(Buffer.from('mp3')),
      convert: jest.fn(),
      play,
      stopPlayback: () => undefined,
      tempDir: () => tmpDir,
      cacheDir: () => path.join(tmpDir, 'cache'),
      cachePolicy: () => ({ enabled: false, limitBytes: 0 }),
      pcmStream: stream.api,
      createPcmTranscoder: createTranscoder(),
      streamSynthesize: async (_text, _voice, _rate, onChunk) => {
        onChunk(Buffer.from([10]));
        onChunk(Buffer.from([20]));
      },
    });

    await engine.speak(buildContext('帧级流式测试。'));

    expect(play).not.toHaveBeenCalled();
    expect(stream.calls).toEqual(['start:16000', 'push', 'push', 'end']);
  });

  it('未发出帧即失败时回退整段合成并经连续流播放', async () => {
    const stream = createStream();
    const shortWav = encodeWav(new Float32Array(160), 16_000, 100);
    const play = jest.fn().mockResolvedValue(undefined);
    const convert = jest.fn(async (_input: string, output: string) => {
      await fs.writeFile(output, shortWav);
    });
    const engine: ReturnType<typeof createEdgeTtsEngine> = createEdgeTtsEngine({
      synthesize: jest.fn().mockResolvedValue(Buffer.from('mp3')),
      convert,
      play,
      stopPlayback: () => undefined,
      tempDir: () => tmpDir,
      cacheDir: () => path.join(tmpDir, 'cache'),
      cachePolicy: () => ({ enabled: false, limitBytes: 0 }),
      pcmStream: stream.api,
      createPcmTranscoder: createTranscoder(),
      streamSynthesize: async () => {
        throw new Error('edge ws boom');
      },
    });

    await engine.speak(buildContext('回退整段测试。'));

    // info 回退走整段 wav，但仍有 PCM 订阅者时经连续流推送而非本地播放器
    expect(convert).toHaveBeenCalledTimes(1);
    expect(play).not.toHaveBeenCalled();
    expect(stream.calls).toContain('push');
    expect(stream.calls).toContain('end');
  });
});
