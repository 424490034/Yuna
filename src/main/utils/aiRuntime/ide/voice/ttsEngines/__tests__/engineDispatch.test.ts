/**
 * TTS 引擎调度单测（引擎选择、回退链、中断清理）
 * @jest-environment node
 */

import { createTtsDispatcher } from '../engineDispatch';
import { TtsEngineError, type TtsEngine } from '../types';
import type { VoiceTtsSettings } from '../../../../../../../shared/ide/voiceTtsSettings';

/** 构造设置快照 */
function makeSettings(ttsEngine: VoiceTtsSettings['ttsEngine']): VoiceTtsSettings {
  return {
    ttsEngine,
    edgeVoice: 'zh-CN-XiaoxiaoNeural',
    localTtsModel: 'mms-en',
    localTtsVoice: '',
  };
}

/** 构造可观测引擎 */
function makeEngine(speak: TtsEngine['speak'], stop: () => void = () => undefined): TtsEngine {
  return { speak, stop };
}

describe('TTS 引擎调度', () => {
  it('系统引擎直接执行，不加载在线/本地引擎', async () => {
    const systemSpeak = jest.fn().mockResolvedValue(undefined);
    const loadEngine = jest.fn();
    const dispatcher = createTtsDispatcher({
      resolveSettings: () => makeSettings('system'),
      system: makeEngine(systemSpeak),
      loadEngine,
    });

    await dispatcher.run('你好', { voice: '系统音色' });

    expect(systemSpeak).toHaveBeenCalledTimes(1);
    expect(loadEngine).not.toHaveBeenCalled();
  });

  it('Edge 失败回退系统语音并记录 warn', async () => {
    const error = new TtsEngineError('EDGE_TTS_FAILED', '网络不可达');
    const systemSpeak = jest.fn().mockResolvedValue(undefined);
    const warn = jest.fn();
    const dispatcher = createTtsDispatcher({
      resolveSettings: () => makeSettings('edge'),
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
      resolveSettings: () => makeSettings('local'),
      system: makeEngine(systemSpeak),
      loadEngine: jest.fn().mockResolvedValue(makeEngine(jest.fn().mockRejectedValue(error))),
      warn,
    });

    await dispatcher.run('本地朗读');

    expect(warn).toHaveBeenCalledTimes(1);
    expect(systemSpeak).toHaveBeenCalledTimes(1);
  });

  it('系统引擎不受禁止回退开关影响，仍正常朗读', async () => {
    const systemSpeak = jest.fn().mockResolvedValue(undefined);
    const dispatcher = createTtsDispatcher({
      resolveSettings: () => makeSettings('system'),
      system: makeEngine(systemSpeak),
      loadEngine: jest.fn(),
    });

    await dispatcher.run('系统朗读', { allowSystemFallback: false });

    expect(systemSpeak).toHaveBeenCalledTimes(1);
  });

  it('禁止系统回退时远端失败直接抛原始错误', async () => {
    const error = new TtsEngineError('EDGE_TTS_FAILED', '网络不可达');
    const systemSpeak = jest.fn().mockResolvedValue(undefined);
    const dispatcher = createTtsDispatcher({
      resolveSettings: () => makeSettings('edge'),
      system: makeEngine(systemSpeak),
      loadEngine: jest.fn().mockResolvedValue(makeEngine(jest.fn().mockRejectedValue(error))),
    });

    await expect(
      dispatcher.run('在线朗读', { allowSystemFallback: false }),
    ).rejects.toBe(error);
    expect(systemSpeak).not.toHaveBeenCalled();
  });

  it('主动中断不回退系统语音', async () => {
    const abort = new TtsEngineError('TTS_ABORTED', '已中断');
    const systemSpeak = jest.fn().mockResolvedValue(undefined);
    const warn = jest.fn();
    const dispatcher = createTtsDispatcher({
      resolveSettings: () => makeSettings('edge'),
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
      resolveSettings: () => makeSettings('edge'),
      system: makeEngine(jest.fn().mockResolvedValue(undefined), systemStop),
      loadEngine: jest.fn().mockResolvedValue(makeEngine(jest.fn().mockResolvedValue(undefined), edgeStop)),
    });

    await dispatcher.run('先加载引擎');
    dispatcher.stop();

    expect(edgeStop).toHaveBeenCalled();
    expect(systemStop).toHaveBeenCalled();
  });

  it('引擎对象按标识缓存，不重复加载', async () => {
    const speak = jest.fn().mockResolvedValue(undefined);
    const loadEngine = jest.fn().mockResolvedValue(makeEngine(speak));
    const dispatcher = createTtsDispatcher({
      resolveSettings: () => makeSettings('edge'),
      system: makeEngine(jest.fn().mockResolvedValue(undefined)),
      loadEngine,
    });

    await dispatcher.run('第一段');
    await dispatcher.run('第二段');

    expect(loadEngine).toHaveBeenCalledTimes(1);
    expect(speak).toHaveBeenCalledTimes(2);
  });

  it('回退系统语音时经 onFallback 透出引擎与原因', async () => {
    const error = new TtsEngineError('EDGE_TTS_FAILED', '网络不可达');
    const systemSpeak = jest.fn().mockResolvedValue(undefined);
    const onFallback = jest.fn();
    const dispatcher = createTtsDispatcher({
      resolveSettings: () => makeSettings('edge'),
      system: makeEngine(systemSpeak),
      loadEngine: jest.fn().mockResolvedValue(makeEngine(jest.fn().mockRejectedValue(error))),
      onFallback,
    });

    await dispatcher.run('在线朗读');

    expect(onFallback).toHaveBeenCalledWith({ engine: 'edge', reason: error });
  });

  it('主动中断不触发 onFallback，禁止回退直接抛错', async () => {
    const abort = new TtsEngineError('TTS_ABORTED', '已中断');
    const failure = new TtsEngineError('EDGE_TTS_FAILED', '网络不可达');
    const onFallback = jest.fn();
    /** 依次抛中断、失败的引擎 */
    const engineError = { thrown: abort };
    const dispatcher = createTtsDispatcher({
      resolveSettings: () => makeSettings('edge'),
      system: makeEngine(jest.fn().mockResolvedValue(undefined)),
      loadEngine: jest
        .fn()
        .mockResolvedValue(
          makeEngine(jest.fn().mockImplementation(() => Promise.reject(engineError.thrown))),
        ),
      onFallback,
    });

    await dispatcher.run('主动中断');

    engineError.thrown = failure;
    await expect(
      dispatcher.run('禁止回退', { allowSystemFallback: false }),
    ).rejects.toBe(failure);

    expect(onFallback).not.toHaveBeenCalled();
  });
});
