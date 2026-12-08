/**
 * Edge 引擎预合成双缓冲测试：prepare 后台合成、speak 命中预取直接播放、缓存关闭时仍生效。
 *
 * @jest-environment node
 */

jest.mock('fluent-ffmpeg', () => {
  /** 假转码器：直接复制文件内容 */
  const ffmpegMock = (): { setFfmpegPath: () => unknown; audioFrequency: () => unknown; audioChannels: () => unknown; audioCodec: () => unknown; format: () => unknown; audioFilters: () => unknown; on: (event: string, handler: () => void) => unknown; save: (out: string) => void } => {
    const chain: Record<string, unknown> = {};
    const self = {
      setFfmpegPath: () => self,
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

import { createEdgeTtsEngine } from '../edgeTtsEngine';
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

describe('Edge 引擎预合成双缓冲', () => {
  let tmpDir = '';

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'edge-prep-'));
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  /** 构造测试引擎（关闭磁盘缓存、注入合成与播放替身） */
  function makeEngine(synthesize: jest.Mock, play: jest.Mock) {
    return createEdgeTtsEngine({
      synthesize,
      play,
      stopPlayback: () => undefined,
      tempDir: () => tmpDir,
      cacheDir: () => path.join(tmpDir, 'cache'),
      cachePolicy: () => ({ enabled: false, limitBytes: 0 }),
    });
  }

  it('prepare 只合成不播放，随后 speak 直接命中且不重复合成', async () => {
    const synthesize = jest.fn().mockResolvedValue(Buffer.from('mp3'));
    const play = jest.fn().mockResolvedValue(undefined);
    const engine = makeEngine(synthesize, play);
    const context = buildContext('第一段足够长的测试文本内容。');

    await engine.prepare?.(context);
    expect(synthesize).toHaveBeenCalledTimes(1);
    expect(play).not.toHaveBeenCalled();

    await engine.speak(context);
    // info 命中预合成：不再重复在线合成
    expect(synthesize).toHaveBeenCalledTimes(1);
    expect(play).toHaveBeenCalledTimes(1);
  });

  it('未 prepare 时 speak 自行合成并播放', async () => {
    const synthesize = jest.fn().mockResolvedValue(Buffer.from('mp3'));
    const play = jest.fn().mockResolvedValue(undefined);
    const engine = makeEngine(synthesize, play);

    await engine.speak(buildContext('未预取的测试文本内容。'));
    expect(synthesize).toHaveBeenCalledTimes(1);
    expect(play).toHaveBeenCalledTimes(1);
  });

  it('关闭磁盘缓存时预取依然生效（内存预取）', async () => {
    const synthesize = jest.fn().mockResolvedValue(Buffer.from('mp3'));
    const play = jest.fn().mockResolvedValue(undefined);
    const engine = makeEngine(synthesize, play);
    const context = buildContext('缓存关闭场景下的测试文本。');

    await engine.prepare?.(context);
    await engine.speak(context);
    expect(synthesize).toHaveBeenCalledTimes(1);
  });

  it('重复 prepare 同一文本不重复合成', async () => {
    const synthesize = jest.fn().mockResolvedValue(Buffer.from('mp3'));
    const play = jest.fn().mockResolvedValue(undefined);
    const engine = makeEngine(synthesize, play);
    const context = buildContext('重复预取的测试文本内容。');

    await engine.prepare?.(context);
    await engine.prepare?.(context);
    expect(synthesize).toHaveBeenCalledTimes(1);
  });

  it('discardPrepared 清空后 speak 需要重新合成', async () => {
    const synthesize = jest.fn().mockResolvedValue(Buffer.from('mp3'));
    const play = jest.fn().mockResolvedValue(undefined);
    const engine = makeEngine(synthesize, play);
    const context = buildContext('丢弃预取后的测试文本。');

    await engine.prepare?.(context);
    engine.discardPrepared?.();
    await engine.speak(context);
    expect(synthesize).toHaveBeenCalledTimes(2);
  });

  it('预取在途时 speak 等待其结果，不并发重复合成', async () => {
    /** 手动控制的合成完成器 */
    let release: (() => void) | undefined;
    const synthesize = jest.fn(
      () =>
        new Promise<Buffer>((resolve) => {
          release = () => resolve(Buffer.from('mp3'));
        }),
    );
    const play = jest.fn().mockResolvedValue(undefined);
    const engine = makeEngine(synthesize, play);
    const context = buildContext('预取在途时的测试文本内容。');

    const preparing = engine.prepare?.(context);
    // info 预取尚未完成即开始播放：应等待同一段预取结果，不得再发起一次合成
    const speaking = engine.speak(context);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(synthesize).toHaveBeenCalledTimes(1);
    release?.();
    await Promise.all([preparing, speaking]);
    expect(synthesize).toHaveBeenCalledTimes(1);
    expect(play).toHaveBeenCalledTimes(1);
  });

  it('预取失败不阻断 speak 自行合成', async () => {
    const synthesize = jest
      .fn()
      .mockRejectedValueOnce(new Error('edge down'))
      .mockResolvedValueOnce(Buffer.from('mp3'));
    const play = jest.fn().mockResolvedValue(undefined);
    const engine = makeEngine(synthesize, play);
    const context = buildContext('预取失败的测试文本内容。');

    await engine.prepare?.(context);
    await engine.speak(context);
    // info 预取失败后播放仍走正常合成路径
    expect(synthesize).toHaveBeenCalledTimes(2);
    expect(play).toHaveBeenCalledTimes(1);
  });
});
