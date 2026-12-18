/**
 * localTtsEngine dsh-matcha 分派单测：模块级单例分派与 stop 级联
 *
 * dshTtsEngine 按替身注入，验证 localTtsEngine 按 localTtsModel==='dsh-matcha'
 * 路由到 dsh 引擎实例且 stop 级联。
 *
 * @jest-environment node
 */
/** dshTtsEngine 替身（验证分派） */
const mockDshSpeak = jest.fn(async (_context: unknown) => undefined);
const mockDshStop = jest.fn();
jest.mock('../dshTtsEngine', () => ({
  createDshTtsEngine: () => ({
    /** 分派验证替身：透传合成上下文 */
    speak: (context: unknown) => mockDshSpeak(context),
    stop: () => mockDshStop(),
  }),
}));

/** transformers pipeline 线替身（隔离原生依赖） */
jest.mock('../../../../inference/localVoicePipeline', () => ({
  peekTtsPipeline: jest.fn(() => null),
  getTtsPipeline: jest.fn(async () => {
    throw new Error('pipeline disabled in test');
  }),
}));

/** 就绪判定替身：dsh-matcha 判就绪（让分派走到引擎调用） */
jest.mock('../../localTtsReadiness', () => ({
  isLocalTtsModelReady: jest.fn(async (model: string) => model === 'dsh-matcha'),
}));

/** GPT-SoVITS 替身 */
jest.mock(
  '../../../../inference/gptsovits/gptsovitsService',
  () => ({
    isGptSovitsTtsReady: jest.fn(() => false),
  }),
);

import { createLocalTtsEngine } from '../localTtsEngine';
import type { TtsVoiceParams } from '../../../../../../../shared/ide/voiceTtsSettings';

/** 基础入口参数（dsh-matcha 档） */
function makeProfile(): TtsVoiceParams {
  return {
    engine: 'local',
    edgeVoice: 'zh-CN-XiaoxiaoNeural',
    localTtsModel: 'dsh-matcha',
    localTtsVoice: '',
    systemVoice: '',
    rate: null,
    volume: 100,
  };
}

/** 构造被测引擎（默认 deps） */
function makeEngine() {
  return createLocalTtsEngine({
    play: jest.fn(async () => undefined),
    tempDir: () => require('node:os').tmpdir(),
  });
}

describe('localTtsEngine dsh-matcha 分派', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('localTtsModel=dsh-matcha 时路由到 dsh 引擎 speak', async () => {
    const engine = makeEngine();
    await engine.speak({
      text: '分派验证',
      profile: makeProfile(),
    });
    expect(mockDshSpeak).toHaveBeenCalledTimes(1);
    expect(mockDshSpeak.mock.calls[0][0]).toMatchObject({
      text: '分派验证',
      profile: { localTtsModel: 'dsh-matcha' },
    });
  });

  it('stop 级联终止 dsh 引擎', () => {
    const engine = makeEngine();
    engine.stop();
    expect(mockDshStop).toHaveBeenCalled();
  });
});
