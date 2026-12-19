/**
 * localTtsEngine dsh 系分派单测：模块级单例分派与 stop 级联
 *
 * dshTtsEngine / dshTtsCloudEngine 按替身注入，验证 localTtsEngine 按
 * localTtsModel==='dsh-matcha' / 'dsh-cloud' 路由到对应引擎实例且 stop 级联。
 *
 * @jest-environment node
 */
import { tmpdir } from 'node:os';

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

/** dshTtsCloudEngine 替身（验证分派） */
const mockCloudSpeak = jest.fn(async (_context: unknown) => undefined);
const mockCloudStop = jest.fn();
jest.mock('../dshTtsCloudEngine', () => ({
  createDshTtsCloudEngine: () => ({
    /** 分派验证替身：透传合成上下文 */
    speak: (context: unknown) => mockCloudSpeak(context),
    stop: () => mockCloudStop(),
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

/** 基础入口参数（dsh 系档位） */
function makeProfile(localTtsModel: 'dsh-matcha' | 'dsh-cloud'): TtsVoiceParams {
  return {
    engine: 'local',
    edgeVoice: 'zh-CN-XiaoxiaoNeural',
    localTtsModel,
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
    tempDir: () => tmpdir(),
  });
}

describe('localTtsEngine dsh 系分派', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('localTtsModel=dsh-matcha 时路由到 dsh 本地引擎 speak', async () => {
    const engine = makeEngine();
    await engine.speak({
      text: '分派验证',
      profile: makeProfile('dsh-matcha'),
    });
    expect(mockDshSpeak).toHaveBeenCalledTimes(1);
    expect(mockDshSpeak.mock.calls[0][0]).toMatchObject({
      text: '分派验证',
      profile: { localTtsModel: 'dsh-matcha' },
    });
    expect(mockCloudSpeak).not.toHaveBeenCalled();
  });

  it('localTtsModel=dsh-cloud 时路由到 dsh 云端引擎 speak', async () => {
    const engine = makeEngine();
    await engine.speak({
      text: '云端分派验证',
      profile: makeProfile('dsh-cloud'),
    });
    expect(mockCloudSpeak).toHaveBeenCalledTimes(1);
    expect(mockCloudSpeak.mock.calls[0][0]).toMatchObject({
      text: '云端分派验证',
      profile: { localTtsModel: 'dsh-cloud' },
    });
    expect(mockDshSpeak).not.toHaveBeenCalled();
  });

  it('stop 级联终止 dsh 本地与云端引擎', () => {
    const engine = makeEngine();
    engine.stop();
    expect(mockDshStop).toHaveBeenCalled();
    expect(mockCloudStop).toHaveBeenCalled();
  });
});
