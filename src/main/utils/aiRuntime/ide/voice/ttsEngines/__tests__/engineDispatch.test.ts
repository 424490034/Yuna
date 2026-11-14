/**
 * TTS 引擎调度单测（入口 profile 选引擎、回退链、中断清理）
 * @jest-environment node
 */

import { createTtsDispatcher, type TtsDispatcherDeps } from '../engineDispatch';
import { TtsEngineError, type TtsEngine } from '../types';
import type {
  TtsEntryId,
  TtsVoiceParams,
  VoiceTtsEngine,
} from '../../../../../../../shared/ide/voiceTtsSettings';

/** 构造入口 profile */
function makeProfile(engine: VoiceTtsEngine): TtsVoiceParams {
  return {
    engine,
    edgeVoice: 'zh-CN-XiaoxiaoNeural',
    localTtsModel: 'mms-en',
    localTtsVoice: '',
    systemVoice: '',
    rate: null,
    volume: 100,
  };
}

/** 构造可观测引擎 */
function makeEngine(speak: TtsEngine['speak'], stop: () => void = () => undefined): TtsEngine {
  return { speak, stop };
}

/** 构造调度器（默认全局系统引擎） */
function makeDispatcher(
  resolveProfile: (entry?: TtsEntryId) => TtsVoiceParams,
  overrides: Partial<TtsDispatcherDeps> = {},
) {
  return createTtsDispatcher({
    resolveProfile,
    system: makeEngine(jest.fn().mockResolvedValue(undefined)),
    loadEngine: jest.fn(),
    ...overrides,
  });
}

describe('TTS 引擎调度', () => {
  it('系统引擎直接执行，不加载在线/本地引擎', async () => {
    const systemSpeak = jest.fn().mockResolvedValue(undefined);
    const loadEngine = jest.fn();
    const dispatcher = createTtsDispatcher({
      resolveProfile: () => makeProfile('system'),
      system: makeEngine(systemSpeak),
      loadEngine,
    });

    await dispatcher.run('你好');

    expect(systemSpeak).toHaveBeenCalledTimes(1);
    expect(loadEngine).not.toHaveBeenCalled();
  });

  it('Edge 失败回退系统语音并记录 warn', async () => {
    const error = new TtsEngineError('EDGE_TTS_FAILED', '网络不可达');
    const systemSpeak = jest.fn().mockResolvedValue(undefined);
    const warn = jest.fn();
    const dispatcher = createTtsDispatcher({
      resolveProfile: () => makeProfile('edge'),
      system: makeEngine(systemSpeak),
      loadEngine: jest.fn().mockResolvedValue(makeEngine(jest.fn().mockRejectedValue(error))),
      warn,
    });

    await dispatcher.run('在线朗读');

    expect(warn).toHaveBeenCalledWith(expect.stringContaining('回退系统语音'), error);
    expect(systemSpeak).toHaveBeenCalledTimes(1);
  });

  it('本地模型未就绪回退系统语音', async () => {
    const error = new TtsEngineError('LOCAL_TTS_NOT_READY', '未下载');
    const systemSpeak = jest.fn().mockResolvedValue(undefined);
    const warn = jest.fn();
    const dispatcher = createTtsDispatcher({
      resolveProfile: () => makeProfile('local'),
      system: makeEngine(systemSpeak),
      loadEngine: jest.fn().mockResolvedValue(makeEngine(jest.fn().mockRejectedValue(error))),
      warn,
    });

    await dispatcher.run('本地朗读');

    expect(warn).toHaveBeenCalledTimes(1);
    expect(systemSpeak).toHaveBeenCalledTimes(1);
  });

  it('按入口解析 profile 选择引擎，并把 entry 透传给解析器', async () => {
    const resolveProfile = jest.fn((entry?: TtsEntryId) =>
      makeProfile(entry === 'pet' ? 'edge' : 'system'),
    );
    const edgeSpeak = jest.fn().mockResolvedValue(undefined);
    const loadEngine = jest.fn().mockResolvedValue(makeEngine(edgeSpeak));
    const dispatcher = createTtsDispatcher({
      resolveProfile,
      system: makeEngine(jest.fn().mockResolvedValue(undefined)),
      loadEngine,
    });

    await dispatcher.run('桌宠播报', { entry: 'pet' });

    expect(resolveProfile).toHaveBeenCalledWith('pet');
    expect(loadEngine).toHaveBeenCalledWith('edge');
    expect(edgeSpeak).toHaveBeenCalledTimes(1);
  });

  it('引擎上下文携带解析后的 profile 与传输参数', async () => {
    const speak = jest.fn().mockResolvedValue(undefined);
    const dispatcher = createTtsDispatcher({
      resolveProfile: () => makeProfile('system'),
      system: makeEngine(speak),
      loadEngine: jest.fn(),
    });

    await dispatcher.run('等待完成', { entry: 'readAloud', awaitCompletion: true });

    expect(speak).toHaveBeenCalledWith(
      expect.objectContaining({
        text: '等待完成',
        profile: expect.objectContaining({ engine: 'system', volume: 100 }),
        options: { entry: 'readAloud', awaitCompletion: true },
      }),
    );
  });

  it('主动中断不回退系统语音', async () => {
    const abort = new TtsEngineError('TTS_ABORTED', '已中断');
    const systemSpeak = jest.fn().mockResolvedValue(undefined);
    const warn = jest.fn();
    const dispatcher = createTtsDispatcher({
      resolveProfile: () => makeProfile('edge'),
      system: makeEngine(systemSpeak),
      loadEngine: jest.fn().mockResolvedValue(makeEngine(jest.fn().mockRejectedValue(abort))),
      warn,
    });

    await dispatcher.run('被中断');

    expect(warn).not.toHaveBeenCalled();
    expect(systemSpeak).not.toHaveBeenCalled();
  });

  it('stop 终止当前引擎、系统引擎与已加载引擎', async () => {
    const edgeStop = jest.fn();
    const systemStop = jest.fn();
    const dispatcher = createTtsDispatcher({
      resolveProfile: () => makeProfile('edge'),
      system: makeEngine(jest.fn().mockResolvedValue(undefined), systemStop),
      loadEngine: jest
        .fn()
        .mockResolvedValue(makeEngine(jest.fn().mockResolvedValue(undefined), edgeStop)),
    });

    await dispatcher.run('先加载引擎');
    dispatcher.stop();

    expect(edgeStop).toHaveBeenCalled();
    expect(systemStop).toHaveBeenCalled();
  });

  it('引擎对象按标识缓存，不重复加载', async () => {
    const speak = jest.fn().mockResolvedValue(undefined);
    const loadEngine = jest.fn().mockResolvedValue(makeEngine(speak));
    const dispatcher = makeDispatcher(() => makeProfile('edge'), { loadEngine });

    await dispatcher.run('第一段');
    await dispatcher.run('第二段');

    expect(loadEngine).toHaveBeenCalledTimes(1);
    expect(speak).toHaveBeenCalledTimes(2);
  });

  it('回退系统语音时经 onFallback 透出引擎与原因', async () => {
    const error = new TtsEngineError('EDGE_TTS_FAILED', '网络不可达');
    const onFallback = jest.fn();
    const dispatcher = createTtsDispatcher({
      resolveProfile: () => makeProfile('edge'),
      system: makeEngine(jest.fn().mockResolvedValue(undefined)),
      loadEngine: jest.fn().mockResolvedValue(makeEngine(jest.fn().mockRejectedValue(error))),
      onFallback,
    });

    await dispatcher.run('在线朗读');

    expect(onFallback).toHaveBeenCalledWith({ engine: 'edge', reason: error });
  });

  it('主动中断不触发 onFallback', async () => {
    const abort = new TtsEngineError('TTS_ABORTED', '已中断');
    const onFallback = jest.fn();
    const dispatcher = createTtsDispatcher({
      resolveProfile: () => makeProfile('edge'),
      system: makeEngine(jest.fn().mockResolvedValue(undefined)),
      loadEngine: jest.fn().mockResolvedValue(makeEngine(jest.fn().mockRejectedValue(abort))),
      onFallback,
    });

    await dispatcher.run('主动中断');

    expect(onFallback).not.toHaveBeenCalled();
  });

  it('本地引擎选择 Kokoro 模型时加载本地引擎并透传模型', async () => {
    const speak = jest.fn().mockResolvedValue(undefined);
    const loadEngine = jest.fn().mockResolvedValue(makeEngine(speak));
    const dispatcher = createTtsDispatcher({
      resolveProfile: () => ({ ...makeProfile('local'), localTtsModel: 'kokoro' }),
      system: makeEngine(jest.fn().mockResolvedValue(undefined)),
      loadEngine,
    });

    await dispatcher.run('Kokoro 朗读');

    expect(loadEngine).toHaveBeenCalledWith('local');
    expect(speak).toHaveBeenCalledWith(
      expect.objectContaining({
        profile: expect.objectContaining({ engine: 'local', localTtsModel: 'kokoro' }),
      }),
    );
  });

  it('Kokoro 未安装时回退系统语音', async () => {
    const error = new TtsEngineError(
      'LOCAL_TTS_NOT_READY',
      'Kokoro 未安装：请先下载模型',
    );
    const systemSpeak = jest.fn().mockResolvedValue(undefined);
    const warn = jest.fn();
    const dispatcher = createTtsDispatcher({
      resolveProfile: () => ({ ...makeProfile('local'), localTtsModel: 'kokoro' }),
      system: makeEngine(systemSpeak),
      loadEngine: jest.fn().mockResolvedValue(makeEngine(jest.fn().mockRejectedValue(error))),
      warn,
    });

    await dispatcher.run('Kokoro 朗读');

    expect(warn).toHaveBeenCalledWith(expect.stringContaining('回退系统语音'), error);
    expect(systemSpeak).toHaveBeenCalledTimes(1);
  });
});
