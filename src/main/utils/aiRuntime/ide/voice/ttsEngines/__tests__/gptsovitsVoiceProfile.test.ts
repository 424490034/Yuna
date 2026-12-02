/**
 * GPT-SoVITS 档案音色解析测试（tts-voice-profiles Task 4）
 *
 * 覆盖：profile.gptsovitsVoiceId 命中注册音色 / 悬空回落默认音色（warn）/ 缓存 key 按音色区分
 * @jest-environment node
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createLocalTtsEngine } from '../localTtsEngine';
import type { TtsVoiceParams } from '../../../../../../../shared/ide/voiceTtsSettings';

const mockSynthesizeWav = jest.fn(async (..._args: unknown[]) => Buffer.from('wav-bytes'));

/** 注册音色表（按 id 索引，测试可注入悬空场景） */
const registeredVoices: Record<string, { id: string }> = {
  'voice-a': { id: 'voice-a' },
  'voice-b': { id: 'voice-b' },
};
/** 默认音色（回落目标） */
const defaultVoice = { id: 'voice-default' };

jest.mock('../../../../inference/gptsovits/gptsovitsServer', () => ({
  ensureGptSovitsServer: jest.fn(async () => true),
  synthesizeGptSovitsWav: (...args: unknown[]) => mockSynthesizeWav(...args),
  stopGptSovitsPlayback: jest.fn(async () => undefined),
  callGptSovitsServer: jest.fn(),
  waitGptSovitsPlayback: jest.fn(),
}));

jest.mock('../../../../inference/gptsovits/gptsovitsVoices', () => ({
  // info getGptSovitsVoiceById：按注册表返回，缺失返回 null（模拟悬空）
  getGptSovitsVoiceById: jest.fn(async (id: string) => registeredVoices[id] ?? null),
  getDefaultGptSovitsVoice: jest.fn(async () => defaultVoice),
}));

jest.mock('../../../../inference/gptsovits/gptsovitsSettings', () => ({
  getGptSovitsSettings: () => ({ speed: 1 }),
}));

// info 告警打桩：引擎层用 console.warn 透出档案音色回落
const mockWarn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);

/** 构造 gptsovits profile（可带档案音色 id） */
function makeProfile(gptsovitsVoiceId?: string): TtsVoiceParams {
  return {
    engine: 'local',
    edgeVoice: 'zh-CN-XiaoxiaoNeural',
    localTtsModel: 'gptsovits',
    localTtsVoice: '',
    systemVoice: '',
    rate: null,
    volume: 100,
    ...(gptsovitsVoiceId ? { gptsovitsVoiceId } : {}),
  };
}

/** 构建引擎实例（独立临时目录） */
function makeEngine() {
  const play = jest.fn().mockResolvedValue(undefined);
  const engine = createLocalTtsEngine({
    isReady: () => true,
    play,
    stopPlayback: jest.fn(),
    tempDir: () => fs.mkdtempSync(path.join(os.tmpdir(), 'gptsovits-vp-')),
    cacheDir: () => fs.mkdtempSync(path.join(os.tmpdir(), 'tts-cache-vp-')),
    cachePolicy: () => ({ enabled: false, limitBytes: 1024 }),
  });
  return { engine, play };
}

describe('GPT-SoVITS 档案音色解析', () => {
  beforeEach(() => {
    mockSynthesizeWav.mockClear();
    mockWarn.mockClear();
  });

  it('档案音色命中：synthesize 收到档案音色 id', async () => {
    const { engine } = makeEngine();
    await engine.speak({ text: '你好', profile: makeProfile('voice-a') });
    expect(mockSynthesizeWav).toHaveBeenCalledWith(
      expect.objectContaining({ voice: 'voice-a' }),
      expect.anything(),
    );
  });

  it('档案音色悬空：回落默认音色 id + warn 日志', async () => {
    const { engine } = makeEngine();
    await engine.speak({ text: '你好', profile: makeProfile('voice-gone') });
    expect(mockSynthesizeWav).toHaveBeenCalledWith(
      expect.objectContaining({ voice: 'voice-default' }),
      expect.anything(),
    );
    expect(mockWarn).toHaveBeenCalled();
  });

  it('未带档案音色（undefined）：沿用默认音色，不 warn', async () => {
    const { engine } = makeEngine();
    await engine.speak({ text: '你好', profile: makeProfile() });
    expect(mockSynthesizeWav).toHaveBeenCalledWith(
      expect.objectContaining({ voice: 'voice-default' }),
      expect.anything(),
    );
    expect(mockWarn).not.toHaveBeenCalled();
  });

  it('不同档案音色缓存 key 不同（同文本两音色各合成一次）', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gptsovits-vp-'));
    const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tts-cache-vp-'));
    const play = jest.fn().mockResolvedValue(undefined);
    const engine = createLocalTtsEngine({
      isReady: () => true,
      play,
      stopPlayback: jest.fn(),
      tempDir: () => tempDir,
      cacheDir: () => cacheDir,
      cachePolicy: () => ({ enabled: true, limitBytes: 10 * 1024 * 1024 }),
    });
    await engine.speak({ text: '同文本', profile: makeProfile('voice-a') });
    await engine.speak({ text: '同文本', profile: makeProfile('voice-b') });
    expect(mockSynthesizeWav).toHaveBeenCalledTimes(2);
  });
});
