/**
 * 本地引擎 Kokoro 模型分发单测
 *
 * @jest-environment node
 */

jest.mock('../kokoroTtsEngine', () => ({
  kokoroTtsEngine: {
    speak: jest.fn().mockResolvedValue(undefined),
    stop: jest.fn(),
  },
}));

import os from 'node:os';
import type { TtsVoiceParams } from '../../../../../../../shared/ide/voiceTtsSettings';
import { kokoroTtsEngine } from '../kokoroTtsEngine';
import { createLocalTtsEngine } from '../localTtsEngine';

/** 构造 Kokoro 入口参数 */
function makeProfile(): TtsVoiceParams {
  return {
    engine: 'local',
    edgeVoice: 'zh-CN-XiaoxiaoNeural',
    localTtsModel: 'kokoro',
    localTtsVoice: 'af_bella',
    systemVoice: '',
    rate: 2,
    volume: 80,
  };
}

describe('本地引擎 Kokoro 分发', () => {
  it('选择 Kokoro 模型时交给 Kokoro 引擎', async () => {
    const engine = createLocalTtsEngine({
      isReady: () => true,
      loadPipeline: jest.fn(),
      play: jest.fn(),
      tempDir: () => os.tmpdir(),
    });

    await engine.speak({ text: 'Hello', profile: makeProfile() });

    expect(kokoroTtsEngine.speak).toHaveBeenCalledWith(
      expect.objectContaining({ text: 'Hello', profile: makeProfile() }),
    );
  });

  it('停止时同步终止 Kokoro 引擎', () => {
    const engine = createLocalTtsEngine({
      isReady: () => true,
      loadPipeline: jest.fn(),
      play: jest.fn(),
      stopPlayback: jest.fn(),
      tempDir: () => os.tmpdir(),
    });

    engine.stop();

    expect(kokoroTtsEngine.stop).toHaveBeenCalled();
  });
});
