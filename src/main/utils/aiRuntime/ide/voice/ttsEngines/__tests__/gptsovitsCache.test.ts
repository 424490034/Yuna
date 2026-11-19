/**
 * GPT-SoVITS 合成缓存：缓存开启时走 /synthesize + 本地播放并复用
 * @jest-environment node
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createLocalTtsEngine } from '../localTtsEngine';
import type { TtsVoiceParams } from '../../../../../../../shared/ide/voiceTtsSettings';

const mockSynthesizeWav = jest.fn(async (..._args: unknown[]) =>
  Buffer.from('wav-bytes'),
);

jest.mock('../../../../inference/gptsovits/gptsovitsServer', () => ({
  ensureGptSovitsServer: jest.fn(async () => true),
  synthesizeGptSovitsWav: (...args: unknown[]) => mockSynthesizeWav(...args),
  stopGptSovitsPlayback: jest.fn(async () => undefined),
  callGptSovitsServer: jest.fn(),
  waitGptSovitsPlayback: jest.fn(),
}));

jest.mock('../../../../inference/gptsovits/gptsovitsVoices', () => ({
  getDefaultGptSovitsVoice: jest.fn(async () => ({
    id: 'voice-1',
    label: 'voice',
    gpt: 'gpt.ckpt',
    sovits: 'sovits.pth',
    refAudio: 'ref.wav',
    promptText: 'prompt',
    promptLang: 'zh',
    textLang: 'zh',
  })),
}));

jest.mock('../../../../inference/gptsovits/gptsovitsSettings', () => ({
  getGptSovitsSettings: () => ({ speed: 1 }),
}));

/** 构造 voice 档 */
const makeProfile = (): TtsVoiceParams => ({
  engine: 'local',
  edgeVoice: 'zh-CN-XiaoxiaoNeural',
  localTtsModel: 'gptsovits',
  localTtsVoice: '',
  systemVoice: '',
  rate: null,
  volume: 100,
});

describe('GPT-SoVITS 合成缓存', () => {
  it('相同文本第二次直接播放缓存', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gptsovits-'));
    const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tts-cache-'));
    const play = jest.fn().mockResolvedValue(undefined);
    const engine = createLocalTtsEngine({
      isReady: () => true,
      play,
      stopPlayback: jest.fn(),
      tempDir: () => tempDir,
      cacheDir: () => cacheDir,
      cachePolicy: () => ({ enabled: true, limitBytes: 10 * 1024 * 1024 }),
    });

    await engine.speak({ text: '开工啦', profile: makeProfile() });
    await engine.speak({ text: '开工啦', profile: makeProfile() });

    expect(mockSynthesizeWav).toHaveBeenCalledTimes(1);
    expect(play).toHaveBeenCalledTimes(2);
    expect(play.mock.calls[1][0]).not.toBe(play.mock.calls[0][0]);
    expect(fs.readdirSync(cacheDir)).toHaveLength(1);
  });
});
